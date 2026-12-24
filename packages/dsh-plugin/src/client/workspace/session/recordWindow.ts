import { msg } from '../i18n/locale.ts';
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { icon } from '../shell/ui.ts';

// Keep short summaries flat. Long summaries share one filter and range across
// groups, so a date with many deliveries cannot hide its activity or milestones.
export type RecordPosition = { filter?: string; start?: number; group?: string; anchor?: string };
type Entry = { id?: string; terms: () => string; render: () => unknown };
type Group = { title?: string; label?: string; entries: Entry[] };
export function groupRows<T>(list: T[], render: (item: T) => unknown, terms: (item: T) => string, title?: string, label?: string, identify?: (item: T) => string): Group {
  return { title, label, entries: list.map(item => ({ id: identify?.(item), render: () => render(item), terms: () => terms(item) })) };
}
const batchSize = 32;
export function createRecordWindow(React: WorkbenchReact) {
  const h = React.createElement;
  const layout = React.useLayoutEffect ?? React.useEffect;
  return function RecordWindow({ groups, position, searchable }: {
    groups: Group[]; position: RecordPosition; searchable?: boolean
  }) {
    const [filter, setFilter] = React.useState(position.filter ?? '');
    const [start, move] = React.useState(position.start ?? 0);
    const [selected, select] = React.useState(position.group ?? '');
    const bar = React.useRef<HTMLDivElement | null>(null);
    const total = groups.reduce((count, group) => count + group.entries.length, 0);
    const large = total > 64 || !!filter || !!selected || !!searchable;
    const grouped = large && groups.length > 1;
    const active = grouped && groups.some(g => g.label === selected) ? selected : '';
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = !words.length ? groups : groups.map(group => ({
      ...group, entries: group.entries.filter(entry => {
        const text = entry.terms().toLowerCase();
        return words.every(word => text.includes(word));
      })
    }));
    const matches = active ? filtered.filter(g => g.label === active) : filtered;
    const count = matches.reduce((n, group) => n + group.entries.length, 0);
    const last = Math.max(0, Math.floor((count - 1) / batchSize) * batchSize);
    // Reading can move a record out of the unread section while its
    // detail is open. Resolve the new page once, then resume normal paging.
    const anchor = position.anchor ? matches.flatMap(g => g.entries).findIndex(e => e.id === position.anchor) : -1;
    const page = anchor < 0 ? start : Math.floor(anchor / batchSize) * batchSize;
    const first = large ? Math.min(page, last) : 0;
    layout(() => {
      position.filter = filter;
      position.group = active;
      position.start = first;
      position.anchor = undefined;
      if (first !== start) move(first);
    }, [filter, active, first, start, position]);
    const end = large ? Math.min(first + batchSize, count) : count;
    const jump = (index: number) => {
      move(index);
      const pane = bar.current?.closest<HTMLElement>('[data-pane]');
      if (pane) pane.scrollTop = 0;
    };
    const category = (label: string, count?: number) => h('button', {
      type: 'button', key: label, 'aria-pressed': label === active,
      onClick: () => { select(label); jump(0); }
    }, label || msg('全部'), count != null && h('b', null, count));
    const step = (name: string, index: number, content: unknown) => h('button', {
      type: 'button', key: name, title: name, 'aria-label': name,
      'aria-disabled': index < 0 || index > last || index === first,
      onClick: () => { if (index >= 0 && index <= last && index !== first) jump(index); }
    }, content);
    let offset = 0;
    const contents = matches.map(({ title, label, entries }) => {
      const begin = offset;
      offset += entries.length;
      const part = entries.slice(Math.max(0, first - begin), Math.max(0, end - begin));
      if (large && !part.length) return null;
      const caption = words.length && label ? label + ' · ' + entries.length + msg(' 条匹配') : title;
      return [caption && h('h3', { key: title }, caption), ...part.map(entry => entry.render())];
    });
    return h('div', { className: 'wn-record-window' },
      large && h('div', { ref: bar, className: 'wn-record-bar' },
        h('label', null, icon(h, 'search', 15), h('input', {
          type: 'search', value: filter, placeholder: msg('按需求、内容或日期查找'), 'aria-label': msg('筛选本清单'),
          onChange: (event: Event) => { setFilter((event.target as HTMLInputElement).value); jump(0); }
        })),
        grouped && h('div', { className: 'wn-record-groups', role: 'group', 'aria-label': msg('记录类型') },
          category(''), filtered.map(g => category(g.label!, g.entries.length))),
        h('div', null, h('span', { role: 'status' }, count
          ? count <= batchSize ? msg('共 ') + count + msg(' 条') : (first + 1) + '–' + end + ' / ' + count + msg(' 条')
          : msg('没有匹配记录')),
          count > batchSize && [
            step(msg('第一组'), 0, msg('最前')), step(msg('上一组'), first - batchSize, icon(h, 'chevron-left', 17)),
            step(msg('下一组'), first + batchSize, icon(h, 'chevron-right', 17)), step(msg('最后一组'), last, msg('最后'))
          ])),
      contents);
  };
}
