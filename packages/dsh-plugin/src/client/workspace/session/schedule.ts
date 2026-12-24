import { msg } from '../i18n/locale.ts';
import { changeId, changeLabel, type Row } from '../domain/data.ts';
import { describeChange } from '../domain/signals.ts';
import { icon, timeButton, type UI } from '../shell/ui.ts';

// Keep the selected decision, today's commitment and the next milestone
// separate. A changed delivery date does not reschedule a task or a node.
export function scheduleRecords(ui: UI, row: Row, id: string) {
  const { h, v } = ui, { r } = row;
  const selected = r.changes.findIndex((_, i) => id === changeId(r, i));
  const records = r.changes.map((c, i) => {
    const target = { kind: 'change' as const, id: changeId(r, i), req: r.id };
    const attrs = { key: i === selected ? 'chosen' : target.id, className: 'wn-record', 'data-occurrence': c.occurredAt, 'data-chosen': i === selected };
    const dates = h('b', null, c.prior, ' → ', c.next);
    const difference = changeLabel(c.prior, c.next);
    const at = c.occurredAt ? v.time(c.occurredAt) : msg('发生时间未知');
    if (i !== selected) return h('article', attrs,
      h('button', { type: 'button', className: 'wn-item', 'data-target': target.id, onClick: () => ui.open(target) },
        h('span', null, dates, h('small', null, difference, ' · ', at)), icon(h, 'chevron-right')));
    const { context, commitment } = describeChange(row, i);
    const proof = c.basis;
    const pair = (name: string, value?: string | number) => h('div', { className: 'wn-fact' },
      h('dt', null, name), h('dd', null, value ?? msg('未知')));
    return h('article', attrs,
      dates, h('div', { className: 'wn-change-at' },
        h('strong', { 'data-delay': c.next > c.prior }, difference), h('span', null, at)),
      h('div', { className: 'wn-commitment' }, h('span', null, context),
        h('strong', null, commitment, ' ', r.currentPlan)),
      h('p', null, proof?.label ?? msg('改期依据未知')),
      h('div', { className: 'wn-change-actions' },
        timeButton(ui, target, msg('定位发生时间')),
        timeButton(ui, { ...target, anchor: 'plan' }, msg('定位新计划'))),
      proof && h('details', null, h('summary', null, msg('查看改期依据'), proof.version != null && msg(' · 版本 ') + proof.version),
        h('dl', { className: 'wn-facts' }, pair(msg('来源'), proof.source), pair(msg('版本'), proof.version),
          pair(msg('观察时间'), v.time(proof.observedAt)), pair(msg('依据编号'), proof.id))));
  });
  const chosen = selected >= 0 ? records.splice(selected, 1)[0] : null;
  const complete = !row.scheduleConflict && r.scheduleCoverage === 'complete';
  const heading = complete
    ? msg('所选改期 · 第 ') + (selected + 1) + msg(' 次，共 ') + r.changes.length + msg(' 次')
    : msg('所选改期 · 已知 ') + r.changes.length + msg(' 条');
  const others = selected >= 0 ? msg('其他改期记录') : msg('改期记录 · ') +
    (complete ? records.length + msg(' 次') : msg('已知 ') + records.length + msg(' 条'));
  return { chosen, heading, others, records: records.reverse() };
}
