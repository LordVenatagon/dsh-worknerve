import { changeId, changeLabel, day, type Row } from './data.ts';
import { describeChange } from './signals.ts';
import { icon, type UI } from './ui.ts';

// Keep the selected decision, today's commitment and the next milestone
// separate. A changed delivery date does not reschedule a task or a node.
export function scheduleRecords(ui: UI, row: Row, id: string, close: () => void) {
  const { h, v, nav } = ui, { r } = row;
  const selected = r.changes.findIndex((_, i) => id === changeId(r, i));
  const records = r.changes.map((c, i) => {
    const target = { kind: 'change' as const, id: changeId(r, i), req: r.id };
    const attrs = { key: i === selected ? 'chosen' : target.id, className: 'wn-record', 'data-occurrence': c.occurredAt, 'data-chosen': i === selected };
    const dates = h('b', null, c.prior, ' → ', c.next);
    const difference = changeLabel(c.prior, c.next);
    const at = c.occurredAt ? v.time(c.occurredAt) : '发生时间未知';
    if (i !== selected) return h('article', attrs,
      h('button', { type: 'button', className: 'wn-item', 'data-target': target.id, onClick: () => ui.open(target) },
        h('span', null, dates, h('small', null, difference, ' · ', at)), icon(h, 'chevron-right')));
    const { context, commitment } = describeChange(row, i);
    const proof = c.basis;
    const pair = (name: string, value?: string | number) => h('div', { className: 'wn-fact' },
      h('dt', null, name), h('dd', null, value ?? '未知'));
    return h('article', attrs,
      dates, h('div', { className: 'wn-change-at' },
        h('strong', { 'data-delay': c.next > c.prior }, difference), h('span', null, at)),
      h('div', { className: 'wn-commitment' }, h('span', null, context),
        h('strong', null, commitment, ' ', r.currentPlan)),
      h('p', null, proof?.label ?? '改期依据未知'),
      h('div', { className: 'wn-change-actions' },
        c.occurredAt && h('button', { type: 'button', className: 'wn-locate', onClick: () => {
          close(); nav.locate(v.atDay(c.occurredAt)!, r.id, target);
        } }, icon(h, 'today'), '定位发生时间'),
        h('button', { type: 'button', className: 'wn-locate', onClick: () => {
          close(); nav.locate(day(c.next), r.id, { ...target, anchor: 'plan' });
        } }, icon(h, 'today'), '定位新计划')),
      proof && h('details', null, h('summary', null, '查看改期依据', proof.version != null && ' · 版本 ' + proof.version),
        h('dl', { className: 'wn-facts' }, pair('来源', proof.source), pair('版本', proof.version),
          pair('观察时间', v.time(proof.observedAt)), pair('依据编号', proof.id))));
  });
  const chosen = selected >= 0 ? records.splice(selected, 1)[0] : null;
  const complete = !row.scheduleConflict && r.scheduleCoverage === 'complete';
  const heading = complete
    ? '所选改期 · 第 ' + (selected + 1) + ' 次，共 ' + r.changes.length + ' 次'
    : '所选改期 · 已知 ' + r.changes.length + ' 条';
  const others = selected >= 0 ? '其他改期记录' : '改期记录 · ' +
    (complete ? records.length + ' 次' : '已知 ' + records.length + ' 条');
  return { chosen, heading, others, records: records.reverse() };
}
