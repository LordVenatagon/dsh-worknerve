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
  return { allDay, wall, instant: value.endsWith('Z') ? millis : undefined,
    date: wall.slice(0, 10), time: wall.slice(11, 16) };
}

// A broken publisher can lose a VEVENT wrapper or put its access rules
// after END:VEVENT. Silently ignoring those lines would turn a partial
// read into a deletion, or a private item into a public appointment.
// Keep calendar metadata (including RFC 7986 UID and CATEGORIES), local
// transitions inside VTIMEZONE and alarm text in their proper contexts.
const calendarFields = new Set(['VERSION', 'PRODID', 'METHOD', 'CALSCALE']);
// A header-only feed is an explicit replacement. Accept only known
// calendar-level properties and vendor extensions there. Unknown lines
// must not silently become an empty set of business days.
const metadata = new Set([...calendarFields, 'NAME', 'DESCRIPTION', 'UID', 'LAST-MODIFIED',
  'URL', 'CATEGORIES', 'REFRESH-INTERVAL', 'SOURCE', 'COLOR', 'IMAGE']);
const eventFields = new Set(['CLASS', 'STATUS', 'DTEND', 'DTSTAMP', 'RECURRENCE-ID',
  'EXDATE', 'EXRULE', 'SEQUENCE', 'TRANSP']);
function misplaced(name: string, parent: string) {
  if (parent === 'VCALENDAR') return !metadata.has(name) && !name.startsWith('X-');
  if (calendarFields.has(name)) return true;
  if (parent === 'VEVENT') return false;
  if (eventFields.has(name)) return true;
  if (name === 'SUMMARY' || name === 'DURATION') return parent !== 'VALARM';
  if (name === 'DTSTART' || name === 'RRULE' || name === 'RDATE')
    return parent !== 'STANDARD' && parent !== 'DAYLIGHT';
  return false;
}

// The library can normalize malformed basic dates, duplicate parameters
// and mismatched END lines before a component is available. Check that small
// loss-prone subset against the same unfolded lines we pass to the parser.
function checkedLines(text: string) {
  if (typeof text !== 'string' || text.length > 1_000_000 || /\r(?!\n)|\0/.test(text)) return invalid();
  const lines = text.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter(Boolean);
  if (lines[0]?.toUpperCase() !== 'BEGIN:VCALENDAR' || lines.at(-1)?.toUpperCase() !== 'END:VCALENDAR') return invalid();
  const stack: string[] = [];
  for (const [index, line] of lines.entries()) {
    const name = /^([A-Za-z0-9-]+)[:;]/.exec(line)?.[1].toUpperCase();
    if (!name) return invalid();
    const parent = stack.at(-1);
    if (name === 'BEGIN' || name === 'END') {
      const component = /^(?:BEGIN|END):([A-Za-z0-9-]+)$/i.exec(line)?.[1].toUpperCase();
      if (!component) return invalid();
      if (name === 'END') {
        if (component !== stack.pop()) return invalid();
      } else {
        const legal = !parent ? component === 'VCALENDAR' && index === 0
          : parent === 'VCALENDAR' ? component === 'VEVENT' || component === 'VTIMEZONE'
          : parent === 'VTIMEZONE' ? component === 'STANDARD' || component === 'DAYLIGHT'
          : parent === 'VEVENT' && component === 'VALARM';
        if (!legal) return invalid();
        stack.push(component);
      }
      continue;
    }
    if (!parent || misplaced(name, parent)) return invalid();
    if (parent !== 'VEVENT') continue;
    if (name === 'CLASS' || name === 'STATUS') {
      if (!/^(?:CLASS|STATUS)(?:;VALUE=TEXT)?:[A-Za-z-]+$/i.test(line)) return invalid();
    }
    if (name === 'DTSTART' || name === 'DTEND') {
      const split = line.indexOf(':');
      if (split < 0) return invalid();
      const fields = new Map<string, string>();
      for (const parameter of line.slice(0, split).split(';').slice(1)) {
        const match = /^(VALUE|TZID)=("[^"]+"|[A-Za-z0-9_+./-]+)$/i.exec(parameter);
        if (!match || fields.has(match[1].toUpperCase())) return invalid();
        fields.set(match[1].toUpperCase(), match[2].replaceAll('"', ''));
      }
      const type = fields.get('VALUE')?.toUpperCase() ?? 'DATE-TIME', value = line.slice(split + 1);
      if (type === 'DATE' ? fields.has('TZID') || !/^\d{8}$/.test(value)
        : type !== 'DATE-TIME' || !/^\d{8}T\d{6}Z?$/.test(value) || (fields.has('TZID') && value.endsWith('Z'))) return invalid();
    }
  }
  if (stack.length) return invalid();
  return lines.join('\r\n');
}

function token(component: Component, key: string, allowed: readonly string[]) {
  const properties = component.getAllProperties(key);
  if (!properties.length) return undefined;
  const value = properties[0].getFirstValue();
  if (properties.length !== 1 || typeof value !== 'string' || !allowed.includes(value.toUpperCase())) return invalid();
  return value.toUpperCase();
}

function decodeCalendar(text: string, options: ICalendarOptions) {
  const root = new ICAL.Component(ICAL.parse(checkedLines(text)));
  if (root.name !== 'vcalendar' || token(root, 'version', ['2.0']) !== '2.0') return invalid();
  const product = root.getFirstPropertyValue('prodid');
  if (typeof product !== 'string' || !product.trim() || root.getAllProperties('prodid').length !== 1) return invalid();
  token(root, 'method', ['PUBLISH']);
  token(root, 'calscale', ['GREGORIAN']);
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
    const visibility = token(event, 'class', ['PUBLIC', 'PRIVATE', 'CONFIDENTIAL']);
    const status = token(event, 'status', ['CANCELLED', 'TENTATIVE', 'CONFIRMED']);
    if ((visibility && visibility !== 'PUBLIC') || status === 'CANCELLED') continue;
    if (event.getAllProperties('summary').length !== 1) return invalid();
    const label = event.getFirstPropertyValue('summary');
    if (typeof label !== 'string' || !label.trim() || label.length > 160) return invalid();
    const start = stamp(event, 'dtstart', businessTimeZone, clock);
    const end = event.hasProperty('dtend') ? stamp(event, 'dtend', businessTimeZone, clock) : undefined;
    // During a UTC offset rollback the end wall clock can precede the start.
    if (end && (start.allDay !== end.allDay ||
      (start.instant !== undefined && end.instant !== undefined ? end.instant <= start.instant : end.wall <= start.wall))) return invalid();
    const kinds = new Set<NextGenCalendarDay['kind']>();
    for (const category of event.getAllProperties('categories').flatMap(p => p.getValues())) {
      if (start.allDay && status !== 'TENTATIVE' && options.dayKinds && Object.hasOwn(options.dayKinds, category)) kinds.add(options.dayKinds[category]);
    }
    if (kinds.size > 1) return invalid();
    const kind = kinds.values().next().value;
    // RFC 5545 DTEND is exclusive. Clip before expansion, including events
    // that begin before the approved window. A date without DTEND lasts one day.
    for (let date = start.date < from ? from : start.date;
      date <= through && (end ? date + 'T00:00:00' < end.wall : date === start.date);
      date = new Date(Date.parse(date) + 86400000).toISOString().slice(0, 10)) {
      if (kind) days.push({ date, label, kind });
      else entries.push({ date, label, ...(start.allDay ? {} : { time: date === start.date ? start.time : '00:00' }) });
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
  let ensureWatch: (() => void) | undefined;
  let cancelled = false;
  const subscription: NextGenCalendarSubscription = {
    ...binding, subject, label, resourceKey, versioning,
    watch(changed, withdrawn, manual = changed) {
      if (cancelled) { withdrawn(); return () => {}; }
      if (refresh) throw new Error('Calendar already subscribed');
      // Keep the local refresh and withdrawal handles alive even if the
      // upstream listener cannot attach. The runtime owns the retry clock.
      refresh = manual;
      withdraw = withdrawn;
      let release: (() => void) | undefined;
      function attach() {
        if (!options.watch || release) return;
        let active = true;
        try {
          const stop = options.watch(() => active ? changed() : Promise.resolve(), () => {
            if (!active || refresh !== manual) return;
            // The upstream withdrew this subscription, not just this view.
            // Binding the same object to a new runtime must not revive it.
            cancelled = true;
            withdrawn();
          });
          if (refresh !== manual) { active = false; stop(); }
          else release = () => { active = false; stop(); };
        } catch {
          active = false;
          throw new Error('Calendar watch unavailable');
        }
      }
      ensureWatch = attach;
      try { attach(); }
      catch (failure) {
        // Count this failed registration as the initial attempt. A later
        // explicit refresh can try again after automatic retries are spent.
        ensureWatch = () => { ensureWatch = attach; throw failure; };
      }
      return () => { refresh = undefined; withdraw = undefined; ensureWatch = undefined; release?.(); };
    },
    async read(request): Promise<NextGenCalendarObservation> {
      request.signal.throwIfAborted();
      ensureWatch?.();
      request.signal.throwIfAborted();
      const response = await options.read(address.href, request);
      request.signal.throwIfAborted();
      const revision = versioning === 'source' ? (typeof response === 'string' ? undefined : response.revision) : request.checkpoint + 1;
      if (revision === undefined) return invalid();
      const text = typeof response === 'string' ? response : response.text;
      const observedAt = typeof response === 'string' ? new Date().toISOString() : response.observedAt;
      // A malformed file needs a new publication. Keep transport failures
      // distinct, and never pass parser diagnostics containing private data.
      try {
        return { ...binding, schema: 'worknerve.nextgen.calendar.v1', coverage: 'complete', mode: 'replace-window',
          revision, observedAt, ...decodeCalendar(text, options) };
      } catch { throw new SyntaxError('Unsupported or incomplete iCalendar feed'); }
    }
  };
  return {
    subscription,
    async refresh() { await refresh?.(); },
    unsubscribe() { cancelled = true; withdraw?.(); }
  };
}
