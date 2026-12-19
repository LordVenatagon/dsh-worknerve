// A read-only iCalendar adapter for a trusted, approved feed. The injected
// reader owns transport, credential resolution and response-size limits.
// Never follow links, alarms, or attachments found inside a calendar.
import ICAL from 'ical.js';
import type {
  NextGenCalendarDay, NextGenCalendarEntry, NextGenCalendarObservation, NextGenCalendarSubscription
} from '@worknerve/contracts/nextgen';

type ReadOptions = Parameters<NextGenCalendarSubscription['read']>[0];
export type ICalendarOptions = Pick<NextGenCalendarSubscription,
  'unit' | 'subject' | 'accountBinding' | 'label' | 'from' | 'through' | 'businessTimeZone' | 'versioning'> & Readonly<{
  url: string;
  /** One full file for this exact URL. Reject failed or partial reads. */
  read(url: string, request: ReadOptions): Promise<string | Readonly<{ text: string; observedAt: string; revision?: number }>>;
  watch?: NextGenCalendarSubscription['watch'];
  /** Only explicitly mapped all-day categories can override a working day. */
  dayKinds?: Readonly<Record<string, NextGenCalendarDay['kind']>>;
}>;

type Component = InstanceType<typeof ICAL.Component>;
const invalid = (): never => { throw new Error('Unsupported or incomplete iCalendar feed'); };
const datePattern = /^\d{4}-\d\d-\d\d$/;
const wallPattern = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ?$/;

function stamp(event: Component, field: string, zone: string, clock: Intl.DateTimeFormat) {
  const properties = event.getAllProperties(field);
  if (properties.length !== 1) return invalid();
  const property = properties[0];
  const value = property.toJSON()[3], tzid = property.getParameter('tzid');
  if (typeof value !== 'string') return invalid();
  const allDay = property.type === 'date';
  if (allDay ? !datePattern.test(value) || tzid :
    property.type !== 'date-time' || !wallPattern.test(value) || (tzid && (tzid !== zone || value.endsWith('Z')))) return invalid();
  const iso = allDay ? value + 'T00:00:00' : value.replace(/Z$/, '');
  const millis = Date.parse(iso + 'Z');
  if (!Number.isFinite(millis) || new Date(millis).toISOString().slice(0, 19) !== iso) return invalid();
  // UTC instants use the business clock. Floating times are wall time
  // in the approved zone. Never use the OS or browser's local clock.
  const wall = value.endsWith('Z') ? clock.format(millis).replace(' ', 'T') : iso;
  return { allDay, wall, date: wall.slice(0, 10), time: wall.slice(11, 16) };
}

function decodeCalendar(text: string, options: ICalendarOptions) {
  if (typeof text !== 'string' || text.length > 1_000_000 || !/^BEGIN:VCALENDAR\r?\n/i.test(text.trim())
    || !/\nEND:VCALENDAR$/i.test(text.trim())) return invalid();
  const root = new ICAL.Component(ICAL.parse(text.trim()));
  if (root.name !== 'vcalendar' || root.getFirstPropertyValue('version') !== '2.0') return invalid();
  const method = root.getFirstPropertyValue('method');
  if (method && method !== 'PUBLISH') return invalid();
  const days: NextGenCalendarDay[] = [], entries: NextGenCalendarEntry[] = [];
  const ids = new Set<string>();
  const { from, through, businessTimeZone } = options;
  const clock = new Intl.DateTimeFormat('sv-SE', { timeZone: businessTimeZone, year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  for (const event of root.getAllSubcomponents()) {
    if (event.name === 'vtimezone') continue;
    if (event.name !== 'vevent' || ['rrule', 'exrule', 'exdate', 'rdate', 'recurrence-id', 'duration']
      .some(field => event.hasProperty(field))) return invalid();
    const id = event.getFirstPropertyValue('uid');
    if (typeof id !== 'string' || !id.trim() || ids.has(id) || event.getAllProperties('uid').length !== 1) return invalid();
    ids.add(id);
    const visibility = event.getFirstPropertyValue('class');
    if ((visibility && visibility !== 'PUBLIC') || event.getFirstPropertyValue('status') === 'CANCELLED') continue;
    const label = event.getFirstPropertyValue('summary');
    if (typeof label !== 'string' || !label.trim() || label.length > 160) return invalid();
    const start = stamp(event, 'dtstart', businessTimeZone, clock);
    const end = event.hasProperty('dtend') ? stamp(event, 'dtend', businessTimeZone, clock) : undefined;
    if (end && (start.allDay !== end.allDay || end.wall <= start.wall)) return invalid();
    const kinds = new Set<NextGenCalendarDay['kind']>();
    for (const category of event.getAllProperties('categories').flatMap(p => p.getValues())) {
      if (start.allDay && options.dayKinds && Object.hasOwn(options.dayKinds, category)) kinds.add(options.dayKinds[category]);
    }
    if (kinds.size > 1) return invalid();
    const kind = kinds.values().next().value;
    // RFC 5545 DTEND is exclusive. Clip before expansion, including events
    // that begin before the approved window. A date without DTEND lasts one day.
    for (let date = start.date < from ? from : start.date;
      date <= through && (end ? date + 'T00:00:00' < end.wall : date === start.date);
      date = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10)) {
      if (kind) days.push({ date, label, kind });
      else entries.push({ date, label, ...(!start.allDay && date === start.date ? { time: start.time } : {}) });
      if (entries.length > 4096 || days.length > 1098) return invalid();
    }
  }
  return { days, entries };
}

/** Bind one address to a single approved adapter instance. webcal addresses
 * are passed to that reader as HTTPS. This API never opens a network socket. */
export async function subscribeICalendar(options: ICalendarOptions) {
  if (!/^(?:webcal|https):\/\/[^\s#\\]+$/i.test(options.url) || options.url.length > 4096) return invalid();
  let address: URL;
  try { address = new URL(options.url.replace(/^webcal:/i, 'https:')); } catch { return invalid(); }
  if (!address.hostname || address.username || address.password) return invalid();
  options = Object.freeze({ ...options, unit: Object.freeze({ ...options.unit }), dayKinds: Object.freeze({ ...options.dayKinds }) });
  const { subject, unit, accountBinding, businessTimeZone, from, through, label, versioning = 'content' } = options;
  const binding = { unit, accountBinding, businessTimeZone, from, through };
  const material = JSON.stringify([address.href, Object.entries(options.dayKinds ?? {}).sort()]);
  const hash = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(material));
  const resourceKey = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  let refresh: (() => Promise<void>) | undefined, withdraw: (() => void) | undefined;
  let cancelled = false;
  const subscription: NextGenCalendarSubscription = {
    ...binding, subject, label, resourceKey, versioning,
    watch(changed, withdrawn) {
      if (cancelled) { withdrawn(); return () => {}; }
      if (refresh) throw new Error('Calendar already subscribed');
      const release = options.watch?.(changed, withdrawn);
      refresh = changed;
      withdraw = withdrawn;
      return () => { refresh = undefined; withdraw = undefined; release?.(); };
    },
    async read(request): Promise<NextGenCalendarObservation> {
      request.signal.throwIfAborted();
      const response = await options.read(address.href, request);
      request.signal.throwIfAborted();
      const revision = versioning === 'source' ? (typeof response === 'string' ? undefined : response.revision) : request.checkpoint + 1;
      if (revision === undefined) return invalid();
      const text = typeof response === 'string' ? response : response.text;
      const observedAt = typeof response === 'string' ? new Date().toISOString() : response.observedAt;
      return { ...binding, schema: 'worknerve.nextgen.calendar.v1', coverage: 'complete', mode: 'replace-window',
        revision, observedAt, ...decodeCalendar(text, options) };
    }
  };
  return {
    subscription,
    async refresh() { await refresh?.(); },
    unsubscribe() { cancelled = true; withdraw?.(); }
  };
}
