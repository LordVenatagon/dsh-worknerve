import { language, msg, term } from '../i18n/locale.ts';
import { activityState, keyOf, md, type Target } from '../domain/data.ts';
import { clamp, projection, unit, type Branch, type Leaf, type Stop } from '../domain/geometry.ts';
import { eventLinks } from '../domain/eventLinks.ts';
import { eventText, strands, taskMoments, tone, type Moment } from '../domain/moments.ts';
import { extractDocClauses, extractDocExcerpt } from './focusSpotlight.ts';
import { stageContext } from '../layers/layerView.ts';
import { packCaptions } from '../domain/rail.ts';
import { icon, type UI } from '../shell/ui.ts';

function material(ui: UI, item: Leaf, historical: boolean, inline = false) {
  const { h, open, v } = ui;
  const agent = v.activity.get(item.id);
  const doc = v.documents.get(item.id);
  const mark = ui.marks.get(item.req);
  const recommended = !ui.nav.gutter && mark && !mark.alternative && !mark.fixed && keyOf(mark.target) === keyOf(item);
  const muted = agent && ui.acknowledged?.has(item.id);
  const context = agent ? muted ? msg('已忽略（仅本次观察）')
    : historical && agent.status === 'pending-confirmation' ? msg('历史待确认（任务已结束）') : term(activityState[agent.status])
    : doc ? msg('更新 · ') + doc.version : inline ? msg('证据') : msg('采集证据');
  const title = [item.title, item.detail, item.source, agent?.summary].filter(Boolean).join(' · ');
  const excerpt = !inline && doc?.text?.trim() ? extractDocExcerpt(doc.text) : '';
  const clauses = !inline && ui.nav.gutter && doc?.text?.trim() ? extractDocClauses(doc.text).slice(0, 3) : undefined;
  const en = language() === 'en';
  const btn = h('button', { type: 'button', className: 'wn-asset', key: clauses?.length ? undefined : item.key,
    'data-spot': recommended ? item.id : undefined, 'aria-description': recommended ? mark.reason : undefined,
    'data-object': item.id, 'data-agent-hint': agent && item.id, 'data-observed': doc?.updatedAt ?? agent?.at ?? v.evidence.get(item.id)?.observedAt, 'data-muted': !!muted,
    title, 'aria-label': title + ' · ' + context, onClick: () => open(item) },
    icon(h, item.kind, 16),
    inline ? doc ? item.title.replace(/^.*? · /, '') + ' ' + doc.version : msg('查看证据') :
      h('span', null, h('b', null, item.title), h('small', null, context, agent && msg(' · 仅供参考')),
        !!excerpt && h('em', { className: 'wn-asset-excerpt' }, excerpt)));
  if (!clauses?.length) return btn;
  return h('div', { key: item.key, className: 'wn-asset-wrap' },
    btn,
    h('div', { className: 'wn-clause-row', role: 'group',
      'aria-label': (en ? 'Jump to clause in ' : '直达条款 · ') + item.title },
    clauses.map(clause => h('button', { key: clause, type: 'button', className: 'wn-clause-chip', 'data-clause': clause,
      'data-tip': (en ? 'Open at "' : '打开并定位到「') + clause + (en ? '"' : '」'),
      onClick: () => open({ kind: 'document', id: item.id, req: v.documentOrigin(item.id, item.req) ?? item.req, match: clause }) }, clause))));
}

function scope(m: Moment) {
  const e = m.event;
  return [e?.targetId && e.source, e?.targetId, e?.attemptId && msg('尝试 ') + e.attemptId,
    e?.environment, e?.version].filter(Boolean).join(' · ');
}

export function chronology(ui: UI, stage: Stop, b: Branch) {
  const { h, v, nav, open } = ui;
  const selected = nav.c.event;
  const { moments, references } = taskMoments(v, b, ui.layers, selected);
  const paired = new Map((selected ? eventLinks(v, selected) : []).map(link => [link.target.id, link]));
  const historical = stage.source.kind !== 'verification' && ['done', 'cancelled'].includes(b.source.state);
  const { x } = projection(nav.lens, nav.d);
  const px = (n: number) => x(n * unit);
  const w = nav.d.width;
  const pad = w < 480 ? 8 : 16;
  const safe = w - (nav.gutter ? 48 : 0);
  const rows = strands(moments, safe, px, selected);
  const gap = 10;
  const column = (safe - 2 * pad + gap) / Math.max(1, rows.length);
  const width = Math.max(1, Math.min(rows.length === 1 ? 552 : 394, column - gap));
  // If the columns fill the row, every date already has a unique place.
  // Only use the time anchors to distribute real spare space.
  const centers = width + gap < column && packCaptions(rows.map(({ pin, x }) => ({
    id: pin.target.id, x: clamp(x, 0, safe), width
  })), safe, gap, pad);
  const place = (m: Moment, detail: string) => {
    const e = m.event!;
    const active = e.id === selected;
    const { title, tag, state } = eventText(v, b, e);
    const goal: Target = m.target;
    const hint = [v.time(m.at), tag, title, scope(m), e.source].filter(Boolean).join(' · ');
    const link = paired.get(e.id);
    const showTag = state || e.type === 'repair';
    return h('div', { className: 'wn-reading-event' },
      h('button', { type: 'button', className: 'wn-reading-line', 'data-record': e.id,
        'aria-current': active ? 'step' : undefined, 'data-tone': tone(state),
        'data-related': link && e.id, 'aria-description': link?.source, 'data-tip': hint, 'aria-label': hint,
        onClick: () => active ? open(goal) : ui.followEvent(b.id, e.id) },
        h('i', null),
        h('span', null,
          showTag && h('b', null, tag, state && term(state) !== tag && ' · ' + term(state)),
          h('span', { className: 'wn-title' }, title),
          detail && h('small', null, detail))),
      !!m.sources.length && h('div', { className: 'wn-run-sources' },
        m.sources.map(item => material(ui, item, historical, true))));
  };
  const group = ({ items, pin, x: point }: typeof rows[number], index: number) => {
    const start = centers && centers.size === rows.length
      ? centers.get(pin.target.id)! - width / 2 : pad + index * column;
    const dx = point - start - 50;
    const outside = point < 0 || point > w;
    const dates = [...new Set(items.map(m => m.date))];
    // Shared context can be printed once. Never imply one version across
    // different runs, even when they have the same local date.
    const contexts = new Map<string, string>();
    for (const date of dates) {
      const values = new Set(items.filter(m => m.date === date && (scope(m) || m.event?.type.startsWith('test-'))).map(scope));
      if (values.size === 1) contexts.set(date, [...values][0]);
    }
    const label = (m: Moment) => {
      const stamp = md(m.date);
      const focused = items.some(it => it.date === m.date && it.target.id === selected);
      return h('div', { className: 'wn-date-knot', 'data-own': focused },
        h('button', { type: 'button', 'data-tip': msg('定位 ') + m.date, 'data-locate-moment': m.target.id,
          onClick: () => ui.locateDay(m.n) }, px(m.n) < 0 ? '← ' : '', stamp, px(m.n) > w ? ' →' : ''),
        contexts.get(m.date) && h('small', null, contexts.get(m.date)));
    };
    return h('section', { className: 'wn-strand', 'data-anchor': pin.target.id,
      key: items[0].target.id, style: { width, marginLeft: start },
      'data-has-focus': items.some(m => m.target.id === selected) ? 'yes' : undefined },
      !outside && h('svg', { className: 'wn-drop', 'aria-hidden': true },
        h('path', { d: 'M' + dx + ' -52 C' + dx + ' -30 0 -26 0 1', stroke: 'currentColor', fill: 'none' })),
      items.map((m, i) => {
        const detail = scope(m);
        const active = m.target.id === selected;
        const related = paired.get(m.target.id);
        return h('div', { key: keyOf(m.target), className: 'wn-moment', 'data-moment': m.target.id,
          'data-highlight': active ? 'selected' : related ? 'linked' : undefined },
          (!i || items[i - 1].date !== m.date) && label(m),
          h('div', { className: 'wn-moment-content' },
            h('time', { dateTime: m.at, 'data-tip': v.time(m.at) + ' · ' + v.displayZone },
              v.time(m.at).slice(11, 16)),
            m.asset ? material(ui, m.asset, historical) :
              place(m, detail !== contexts.get(m.date) ? detail : '')));
      }));
  };
  const testing = stage.source.kind === 'verification';
  return h('div', { className: 'wn-journal', 'data-activity': b.id, 'data-native': 'task',
    'aria-label': (testing ? msg('测试经过') : msg('任务活动')) + ' · ' + v.displayZone },
    rows.length > 0 && h('div', { className: 'wn-strands' }, rows.map(group)),
    !moments.length && !references.length && ui.layers.enabled
      ? h('div', null,
        h('div', { className: 'wn-layer-empty' },
          h('button', { type: 'button', onClick: () => open(b) }, msg('查看当前对象详情')),
          !!v.taskHistory.get(b.id)?.length && !ui.layers.isLayerActive('changes') &&
            h('button', { type: 'button', 'data-add-layer': 'activity',
              onClick: () => ui.layers.select([...ui.layers.enabled!, 'changes']) }, msg('显示任务记录'))),
        nav.local && stageContext(ui, nav.local))
      : !ui.layers.enabled && !moments.length && !references.length && h('p', { className: 'wn-no-activities' }, msg('暂无任务执行记录')),
    !!references.length && h('div', { className: 'wn-references' },
      references.map(item => material(ui, item, historical))));
}
