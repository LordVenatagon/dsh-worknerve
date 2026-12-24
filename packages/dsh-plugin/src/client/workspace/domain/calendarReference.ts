import { language, msg, term } from '../i18n/locale.ts';
import { day, iso, md, type View } from './data.ts';

// A civil minute on the user's device, never a new source observation.
export function localClock(now = new Date()) {
  const two = (n: number) => String(n).padStart(2, '0');
  const date = now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate());
  const minutes = now.getHours() * 60 + now.getMinutes();
  return { date, time: two(now.getHours()) + ':' + two(now.getMinutes()), at: day(date) - .5 + minutes / 1440 };
}

export function watchClock(update: (clock: ReturnType<typeof localClock>) => void) {
  let timer: number;
  function refresh() {
    window.clearTimeout(timer);
    const now = new Date();
    update(localClock(now));
    if (!document.hidden) timer = window.setTimeout(refresh, 60_050 - now.getTime() % 60_000);
  }
  refresh();
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', refresh);
  return () => {
    window.clearTimeout(timer);
    window.removeEventListener('pageshow', refresh);
    window.removeEventListener('focus', refresh);
    document.removeEventListener('visibilitychange', refresh);
  };
}

// Choose a legible interval, down to five minutes at reading distance.
export function minuteStep(pixelsPerDay: number) {
  return [5, 10, 15, 30, 60, 120, 180, 240, 360, 720]
    .find(n => pixelsPerDay * n / 1440 >= (n < 60 ? 52 : 31)) ?? 720;
}
export function timeLabel(minutes: number) {
  return String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
}

// Display reference only. Do not inject public dates into the authorized
// work calendar or infer a business commitment from a national holiday.
const names = ['元旦', '春节', '清明节', '劳动节', '端午节', '中秋节', '国庆节'];
type Exception = { kind: 'holiday' | 'workday'; name: string };
const exceptions = new Map<string, Exception>();
function year(year: number, periods: [number, number, ...number[]][]) {
  const date = (n: number) => year + '-' + String(Math.floor(n / 100)).padStart(2, '0') + '-' + String(n % 100).padStart(2, '0');
  periods.forEach(([first, last, ...work], i) => {
    for (let n = first; n <= last; n++) {
      exceptions.set(date(n), { kind: 'holiday', name: names[i] });
    }
    for (const n of work) exceptions.set(date(n), { kind: 'workday', name: names[i] });
  });
}
// 国办发明电〔2025〕7号 https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm
year(2026, [[101, 103, 104], [215, 223, 214, 228], [404, 406], [501, 505, 509],
  [619, 621], [925, 927], [1001, 1007, 920, 1010]]);
// 国办发明电〔2026〕10号 https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm
year(2027, [[101, 103], [205, 213, 131, 214], [403, 405], [501, 505, 508],
  [609, 609], [915, 915], [1001, 1007, 926, 1009]]);

export function calendarMark(view: Pick<View, 'calendar'>, date: string) {
  const source = view.calendar.get(date);
  const entry = exceptions.get(date);
  const national = entry && { kind: entry.kind, label: term(entry.name) + (entry.kind === 'holiday' ? msg('放假') : msg('补班')) };
  if (source) return { kind: source.kind, project: !national || source.kind !== national.kind, label: source.label + msg('（来源日历）')
    + (national ? msg(' · 中国大陆') + national.label : '') };
  if (national) return { ...national, project: false, label: msg('中国大陆') + national.label };
}

// Apply only to generated relative captions. Never rewrite a source title.
export function datedCaption(text: string, observed: string, today: string) {
  if (observed === today) return text;
  if (language() === 'en') return text.replace(/in two days|tomorrow|today/gi, word =>
    md(iso(day(observed) + (word.toLowerCase() === 'tomorrow' ? 1 : word.toLowerCase() === 'in two days' ? 2 : 0))) + ' ').trim();
  return text.replace(/今天|今日|明天|后天/g, word =>
    md(iso(day(observed) + (word === '明天' ? 1 : word === '后天' ? 2 : 0))) + ' ').trim();
}
