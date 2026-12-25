// A read-only iCalendar adapter for a trusted, approved feed. The injected
// reader owns transport, credential resolution and response-size limits.
// Never follow links, alarms, or attachments found inside a calendar.
import ICAL from 'ical.js';
import type { CalendarDayKind, CalendarRole } from '@worknerve/contracts/adapter-sdk';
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

export type IcsAdapterParseOptions = Readonly<{
  from: string;
  through: string;
  businessTimeZone: string;
  role: CalendarRole;
}>;

export type IcsAdapterParseResult =
  | Readonly<{
      ok: true;
      days: readonly Readonly<{ date: string; kind: CalendarDayKind; label: string }>[];
      entries: readonly Readonly<{ date: string; time?: string; label: string }>[];
      warnings?: readonly string[];
    }>
  | Readonly<{ ok: false; reason: string }>;

const MAX_RECURRENCE_OCCURRENCES_PER_EVENT = 120;
const MAX_RECURRENCE_ITERATION_STEPS = 2500;

const VALID_ADAPTER_ROLES = new Set<CalendarRole>([
  'public-statutory',
  'enterprise-workday',
  'enterprise-freeze',
  'enterprise-release',
  'personal-private'
]);

class AdapterIcsParseError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

type AdapterTimeStamp = Readonly<{
  allDay: boolean;
  wall: string;
  instant: number | undefined;
  date: string;
  time: string;
}>;

type AdapterPropertyTime = Readonly<{
  stamp: AdapterTimeStamp;
  icalTime: InstanceType<typeof ICAL.Time>;
  tzid: string | undefined;
  isUtc: boolean;
}>;

function isValidIsoDate(value: string): boolean {
  if (!datePattern.test(value)) return false;
  const millis = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(millis) && new Date(millis).toISOString().slice(0, 10) === value;
}

function addDaysIsoDate(isoDate: string, deltaDays: number): string {
  return new Date(Date.parse(`${isoDate}T00:00:00Z`) + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function makeZoneClock(timeZone: string): Intl.DateTimeFormat | undefined {
  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23'
    });
  } catch {
    return undefined;
  }
}

function resolveZoneWallToUtc(isoWall: string, zoneClock: Intl.DateTimeFormat): number | undefined {
  const guess = Date.parse(`${isoWall}Z`);
  if (!Number.isFinite(guess)) return undefined;
  const wall1 = zoneClock.format(guess).replace(' ', 'T');
  const offset1 = Date.parse(`${wall1}Z`) - guess;
  let instant = guess - offset1;
  const wall2 = zoneClock.format(instant).replace(' ', 'T');
  if (wall2 !== isoWall) {
    const offset2 = Date.parse(`${wall2}Z`) - instant;
    instant = guess - offset2;
  }
  return zoneClock.format(instant).replace(' ', 'T') === isoWall ? instant : undefined;
}

function classifyAdapterToken(value: string): CalendarDayKind | undefined {
  const upper = value.trim().toUpperCase();
  if (!upper) return undefined;
  if (upper.includes('FREEZE') || upper.includes('封网') || upper.includes('禁发')) return 'freeze';
  if (upper.includes('RELEASE') || upper.includes('发版窗口') || upper.includes('发布窗口')) return 'release-window';
  if (upper.includes('WORKDAY') || upper.includes('调休上班') || upper.includes('补班')) return 'workday';
  if (upper.includes('HOLIDAY') || upper.includes('休假') || upper.includes('放假')) return 'holiday';
  return undefined;
}

function classifyAdapterDayKind(
  categories: readonly string[],
  summary: string,
  role: CalendarRole
): CalendarDayKind {
  const kinds = new Set<CalendarDayKind>();
  for (const raw of categories) {
    for (const part of raw.split(',')) {
      const k = classifyAdapterToken(part);
      if (k) kinds.add(k);
    }
  }
  if (kinds.size > 1) throw new AdapterIcsParseError('conflicting-categories');
  const fromCategory = kinds.values().next().value;
  if (fromCategory) return fromCategory;
  const fromSummary = classifyAdapterToken(summary);
  if (fromSummary) return fromSummary;
  if (role === 'enterprise-freeze') return 'freeze';
  if (role === 'enterprise-release') return 'release-window';
  if (role === 'enterprise-workday') return 'workday';
  return 'holiday';
}

function stampIcalTimeValue(
  icalTime: InstanceType<typeof ICAL.Time>,
  tzid: string | undefined,
  isUtc: boolean,
  businessTimeZone: string,
  clock: Intl.DateTimeFormat,
  vtimezones: ReadonlyMap<string, InstanceType<typeof ICAL.Timezone>>,
  tzClockCache: Map<string, Intl.DateTimeFormat | null>
): AdapterTimeStamp {
  const y = String(icalTime.year).padStart(4, '0');
  const mo = String(icalTime.month).padStart(2, '0');
  const d = String(icalTime.day).padStart(2, '0');
  if (icalTime.isDate) {
    if (tzid) throw new AdapterIcsParseError('invalid-date-format');
    const date = `${y}-${mo}-${d}`;
    if (!isValidIsoDate(date)) throw new AdapterIcsParseError('invalid-date-format');
    return { allDay: true, wall: `${date}T00:00:00`, instant: undefined, date, time: '00:00' };
  }
  if (tzid && isUtc) {
    throw new AdapterIcsParseError('invalid-datetime-format');
  }
  const h = String(icalTime.hour).padStart(2, '0');
  const mi = String(icalTime.minute).padStart(2, '0');
  const s = String(icalTime.second).padStart(2, '0');
  const iso = `${y}-${mo}-${d}T${h}:${mi}:${s}`;
  const parsedMs = Date.parse(`${iso}Z`);
  if (!Number.isFinite(parsedMs) || new Date(parsedMs).toISOString().slice(0, 19) !== iso) {
    throw new AdapterIcsParseError('invalid-datetime-format');
  }
  if (isUtc) {
    const wall = clock.format(parsedMs).replace(' ', 'T');
    return { allDay: false, wall, instant: parsedMs, date: wall.slice(0, 10), time: wall.slice(11, 16) };
  }
  if (typeof tzid === 'string' && tzid.length > 0) {
    if (tzid === businessTimeZone) {
      return { allDay: false, wall: iso, instant: undefined, date: iso.slice(0, 10), time: iso.slice(11, 16) };
    }
    let tzClock = tzClockCache.get(tzid);
    if (tzClock === undefined) {
      tzClock = makeZoneClock(tzid) ?? null;
      tzClockCache.set(tzid, tzClock);
    }
    if (tzClock) {
      const instant = resolveZoneWallToUtc(iso, tzClock);
      if (instant === undefined) throw new AdapterIcsParseError('invalid-datetime-format');
      const wall = clock.format(instant).replace(' ', 'T');
      return { allDay: false, wall, instant, date: wall.slice(0, 10), time: wall.slice(11, 16) };
    }
    const vtz = vtimezones.get(tzid);
    if (vtz) {
      const zoned = ICAL.Time.fromDateTimeString(iso);
      zoned.zone = vtz;
      const instant = zoned.convertToZone(ICAL.Timezone.utcTimezone).toJSDate().getTime();
      if (!Number.isFinite(instant)) throw new AdapterIcsParseError('invalid-tzid');
      const wall = clock.format(instant).replace(' ', 'T');
      return { allDay: false, wall, instant, date: wall.slice(0, 10), time: wall.slice(11, 16) };
    }
    throw new AdapterIcsParseError('invalid-tzid');
  }
  // Floating wall time is interpreted in businessTimeZone, never the OS clock.
  return { allDay: false, wall: iso, instant: undefined, date: iso.slice(0, 10), time: iso.slice(11, 16) };
}

function readAdapterPropertyTime(
  event: Component,
  field: string,
  businessTimeZone: string,
  clock: Intl.DateTimeFormat,
  vtimezones: ReadonlyMap<string, InstanceType<typeof ICAL.Timezone>>,
  tzClockCache: Map<string, Intl.DateTimeFormat | null>
): AdapterPropertyTime {
  const properties = event.getAllProperties(field);
  if (properties.length !== 1) throw new AdapterIcsParseError(`invalid-${field}`);
  const property = properties[0];
  const value = property.toJSON()[3];
  const rawTzid = property.getParameter('tzid');
  if (typeof value !== 'string') throw new AdapterIcsParseError(`invalid-${field}`);
  if (rawTzid !== undefined && (typeof rawTzid !== 'string' || rawTzid.length === 0)) {
    throw new AdapterIcsParseError('invalid-tzid');
  }
  const tzid = typeof rawTzid === 'string' ? rawTzid : undefined;
  const allDay = property.type === 'date';
  if (allDay) {
    if (!datePattern.test(value) || tzid || !isValidIsoDate(value)) {
      throw new AdapterIcsParseError('invalid-date-format');
    }
    const icalTime = ICAL.Time.fromDateString(value);
    const stamp = stampIcalTimeValue(icalTime, undefined, false, businessTimeZone, clock, vtimezones, tzClockCache);
    return { stamp, icalTime, tzid: undefined, isUtc: false };
  }
  if (property.type !== 'date-time' || !wallPattern.test(value) || (tzid && value.endsWith('Z'))) {
    throw new AdapterIcsParseError('invalid-datetime-format');
  }
  const rawIso = value.replace(/Z$/, '');
  const rawMs = Date.parse(`${rawIso}Z`);
  if (!Number.isFinite(rawMs) || new Date(rawMs).toISOString().slice(0, 19) !== rawIso) {
    throw new AdapterIcsParseError('invalid-datetime-format');
  }
  const isUtc = value.endsWith('Z');
  const icalTime = ICAL.Time.fromDateTimeString(value);
  const stamp = stampIcalTimeValue(icalTime, tzid, isUtc, businessTimeZone, clock, vtimezones, tzClockCache);
  return { stamp, icalTime, tzid, isUtc };
}

function readAdapterDuration(
  event: Component,
  startAllDay: boolean
): InstanceType<typeof ICAL.Duration> | undefined {
  const durProps = event.getAllProperties('duration');
  if (durProps.length === 0) return undefined;
  if (durProps.length > 1) throw new AdapterIcsParseError('duplicate-duration');
  if (event.hasProperty('dtend')) throw new AdapterIcsParseError('conflicting-dtend-and-duration');
  const firstVal = durProps[0].getFirstValue();
  let dur: InstanceType<typeof ICAL.Duration>;
  if (firstVal instanceof ICAL.Duration) {
    dur = firstVal.clone();
  } else if (typeof firstVal === 'string' && ICAL.Duration.isValueString(firstVal)) {
    dur = ICAL.Duration.fromString(firstVal);
  } else {
    throw new AdapterIcsParseError('invalid-duration');
  }
  if (dur.isNegative || dur.toSeconds() <= 0) {
    throw new AdapterIcsParseError('invalid-duration');
  }
  if (startAllDay && (dur.hours !== 0 || dur.minutes !== 0 || dur.seconds !== 0)) {
    throw new AdapterIcsParseError('mismatched-duration-type');
  }
  return dur;
}

function validateEndAgainstStart(start: AdapterTimeStamp, end: AdapterTimeStamp | undefined): void {
  if (!end) return;
  if (start.allDay !== end.allDay) {
    throw new AdapterIcsParseError('mismatched-dtend-type');
  }
  const validRange = start.instant !== undefined && end.instant !== undefined
    ? end.instant > start.instant
    : end.wall > start.wall;
  if (!validRange) {
    throw new AdapterIcsParseError('invalid-dtend-range');
  }
}

/**
 * Strips any individual VEVENT block whose RRULE string cannot be parsed by
 * `ICAL.Recur.fromString`, recording an explicit non-fatal warning instead of
 * failing `ICAL.parse` for the entire calendar feed. Structural, date, and
 * header integrity was already verified fail-closed by `checkedLines`.
 */
function stripMalformedRruleVevents(normalizedText: string, warnings: string[]): string {
  const lines = normalizedText.split('\r\n');
  const out: string[] = [];
  let veventLines: string[] | undefined;
  let subDepth = 0;
  let hasMalformedRrule = false;
  let veventUid: string | undefined;

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (!veventLines) {
      if (upper === 'BEGIN:VEVENT') {
        veventLines = [line];
        subDepth = 0;
        hasMalformedRrule = false;
        veventUid = undefined;
      } else {
        out.push(line);
      }
      continue;
    }

    veventLines.push(line);
    if (upper.startsWith('BEGIN:')) {
      subDepth += 1;
      continue;
    }
    if (upper.startsWith('END:')) {
      if (upper === 'END:VEVENT' && subDepth === 0) {
        if (hasMalformedRrule) {
          warnings.push(`skipped-malformed-rrule:${veventUid ?? 'vevent'}`);
        } else {
          out.push(...veventLines);
        }
        veventLines = undefined;
      } else {
        subDepth = Math.max(0, subDepth - 1);
      }
      continue;
    }

    if (subDepth === 0) {
      const uidMatch = /^UID(?:;[^:]*)?:(.*)$/i.exec(line);
      if (uidMatch && uidMatch[1].trim()) {
        veventUid = uidMatch[1].trim().slice(0, 64);
      }
      const rruleMatch = /^RRULE(?:;[^:]*)?:(.*)$/i.exec(line);
      if (rruleMatch) {
        const rawRule = rruleMatch[1].trim();
        if (!rawRule) {
          hasMalformedRrule = true;
        } else {
          try {
            ICAL.Recur.fromString(rawRule);
          } catch {
            hasMalformedRrule = true;
          }
        }
      }
    }
  }

  return out.join('\r\n');
}

function emitClippedOccurrence(
  start: AdapterTimeStamp,
  end: AdapterTimeStamp | undefined,
  label: string,
  isBusinessDayOverride: boolean,
  kind: CalendarDayKind,
  from: string,
  through: string,
  days: Readonly<{ date: string; kind: CalendarDayKind; label: string }>[],
  entries: Readonly<{ date: string; time?: string; label: string }>[]
): void {
  // RFC 5545 DTEND is exclusive. Clip to [from, through] before expansion.
  for (
    let date = start.date < from ? from : start.date;
    date <= through && (end ? `${date}T00:00:00` < end.wall : date === start.date);
    date = addDaysIsoDate(date, 1)
  ) {
    if (isBusinessDayOverride) {
      days.push(Object.freeze({ date, kind, label }));
    } else {
      entries.push(Object.freeze(
        start.allDay
          ? { date, label }
          : { date, time: date === start.date ? start.time : '00:00', label }
      ));
    }
    if (entries.length > 4096 || days.length > 1098) {
      throw new AdapterIcsParseError('window-limit-exceeded');
    }
  }
}

/**
 * Full RFC 5545 iCalendar parser for the public `public.ical` adapter plugin,
 * reusing the repository's audited `ical.js` parser and strict fail-closed
 * structural validation (`checkedLines`), while supporting `DURATION` and
 * bounded `RRULE` / `RDATE` / `EXDATE` / `RECURRENCE-ID` expansion inside
 * `[from, through]`. Designed to be injected into
 * `createICalendarPlugin({ parseFeed: parseIcsWithIcalJs })` by the DSH host.
 */
export function parseIcsWithIcalJs(
  text: string,
  options: IcsAdapterParseOptions
): IcsAdapterParseResult {
  if (!isValidIsoDate(options.from) || !isValidIsoDate(options.through) || options.from > options.through) {
    return { ok: false, reason: 'invalid-window' };
  }
  if (!VALID_ADAPTER_ROLES.has(options.role)) {
    return { ok: false, reason: 'invalid-calendar-role' };
  }
  const clock = makeZoneClock(options.businessTimeZone);
  if (!clock) {
    return { ok: false, reason: 'invalid-timezone' };
  }

  let normalizedText: string;
  try {
    normalizedText = checkedLines(text);
  } catch {
    return { ok: false, reason: 'malformed-ics' };
  }

  const warnings: string[] = [];
  const sanitizedText = stripMalformedRruleVevents(normalizedText, warnings);

  try {
    const root = new ICAL.Component(ICAL.parse(sanitizedText));
    if (root.name !== 'vcalendar') return { ok: false, reason: 'malformed-ics' };
    if (root.getAllProperties('version').length > 0 && token(root, 'version', ['2.0']) !== '2.0') {
      return { ok: false, reason: 'unsupported-version' };
    }
    const prodids = root.getAllProperties('prodid');
    if (prodids.length > 1) return { ok: false, reason: 'malformed-ics' };
    if (prodids.length === 1) {
      const product = prodids[0].getFirstValue();
      if (typeof product !== 'string' || !product.trim()) return { ok: false, reason: 'malformed-ics' };
    }
    token(root, 'method', ['PUBLISH']);
    token(root, 'calscale', ['GREGORIAN']);

    const vtimezones = new Map<string, InstanceType<typeof ICAL.Timezone>>();
    for (const sub of root.getAllSubcomponents('vtimezone')) {
      const tz = new ICAL.Timezone(sub);
      if (typeof tz.tzid === 'string' && tz.tzid.trim()) {
        vtimezones.set(tz.tzid, tz);
      }
    }

    const tzClockCache = new Map<string, Intl.DateTimeFormat | null>();
    const days: Readonly<{ date: string; kind: CalendarDayKind; label: string }>[] = [];
    const entries: Readonly<{ date: string; time?: string; label: string }>[] = [];
    const { from, through, businessTimeZone, role } = options;

    // Pass 1: Validate component types, UID uniqueness, and RECURRENCE-ID pairings.
    const masterUids = new Set<string>();
    const recurringMasterUids = new Set<string>();
    const exceptionKeys = new Set<string>();

    for (const sub of root.getAllSubcomponents()) {
      if (sub.name === 'vtimezone') continue;
      if (sub.name !== 'vevent') return { ok: false, reason: 'unsupported-component' };

      const uidProps = sub.getAllProperties('uid');
      if (uidProps.length > 1) return { ok: false, reason: 'duplicate-uid' };
      const rawUid = uidProps.length === 1 ? uidProps[0].getFirstValue() : undefined;
      if (uidProps.length === 1 && (typeof rawUid !== 'string' || !rawUid.trim())) {
        return { ok: false, reason: 'duplicate-uid' };
      }
      const uid = typeof rawUid === 'string' ? rawUid.trim() : undefined;

      const recIdProps = sub.getAllProperties('recurrence-id');
      if (recIdProps.length > 1) return { ok: false, reason: 'invalid-recurrence-id' };

      if (recIdProps.length === 1) {
        if (!uid) return { ok: false, reason: 'incomplete-vevent' };
        readAdapterPropertyTime(sub, 'recurrence-id', businessTimeZone, clock, vtimezones, tzClockCache);
        const exKey = `${uid}::${String(recIdProps[0].toJSON()[3])}`;
        if (exceptionKeys.has(exKey)) return { ok: false, reason: 'duplicate-uid' };
        exceptionKeys.add(exKey);
      } else if (uid) {
        if (masterUids.has(uid)) return { ok: false, reason: 'duplicate-uid' };
        masterUids.add(uid);
        if (sub.hasProperty('rrule') || sub.hasProperty('rdate')) {
          recurringMasterUids.add(uid);
        }
      }
    }

    const stopAfterDate = addDaysIsoDate(through, 2);

    // Helper to validate a VEVENT's summary, categories, dtstart, and dtend/duration.
    const validateEventDefinition = (comp: Component, fallbackLabel?: string) => {
      const visibility = token(comp, 'class', ['PUBLIC', 'PRIVATE', 'CONFIDENTIAL']);
      const status = token(comp, 'status', ['CANCELLED', 'TENTATIVE', 'CONFIRMED']);
      if (status === 'CANCELLED') {
        return { skipped: true as const };
      }
      if (role !== 'personal-private' && visibility && visibility !== 'PUBLIC') {
        return { skipped: true as const };
      }
      const summaryProps = comp.getAllProperties('summary');
      let label: string;
      if (summaryProps.length === 0 && fallbackLabel !== undefined) {
        label = fallbackLabel;
      } else {
        if (summaryProps.length !== 1) throw new AdapterIcsParseError('incomplete-vevent');
        const rawLabel = comp.getFirstPropertyValue('summary');
        if (typeof rawLabel !== 'string' || !rawLabel.trim() || rawLabel.length > 160) {
          throw new AdapterIcsParseError('invalid-summary');
        }
        label = rawLabel.trim();
      }

      const startInfo = readAdapterPropertyTime(comp, 'dtstart', businessTimeZone, clock, vtimezones, tzClockCache);
      const durationObj = readAdapterDuration(comp, startInfo.stamp.allDay);
      let endInfo: AdapterPropertyTime | undefined;
      let endStamp: AdapterTimeStamp | undefined;
      if (comp.hasProperty('dtend')) {
        endInfo = readAdapterPropertyTime(comp, 'dtend', businessTimeZone, clock, vtimezones, tzClockCache);
        endStamp = endInfo.stamp;
      } else if (durationObj) {
        const computedEnd = startInfo.icalTime.clone();
        computedEnd.addDuration(durationObj);
        endStamp = stampIcalTimeValue(
          computedEnd,
          startInfo.tzid,
          startInfo.isUtc,
          businessTimeZone,
          clock,
          vtimezones,
          tzClockCache
        );
      }
      validateEndAgainstStart(startInfo.stamp, endStamp);

      const categories = comp
        .getAllProperties('categories')
        .flatMap(p => p.getValues())
        .filter((v): v is string => typeof v === 'string');
      const isBusinessDayOverride = startInfo.stamp.allDay && role !== 'personal-private' && status !== 'TENTATIVE';
      const kind = isBusinessDayOverride ? classifyAdapterDayKind(categories, label, role) : 'holiday';

      return {
        skipped: false as const,
        label,
        status,
        startInfo,
        endInfo,
        durationObj,
        endStamp,
        isBusinessDayOverride,
        kind
      };
    };

    // Pass 2: Validate all VEVENTs (including attached RECURRENCE-ID exceptions) and expand within [from, through].
    for (const event of root.getAllSubcomponents()) {
      if (event.name === 'vtimezone') continue;

      const uidVal = event.getFirstPropertyValue('uid');
      const uid = typeof uidVal === 'string' && uidVal.trim() ? uidVal.trim() : undefined;
      const isAttachedException = event.hasProperty('recurrence-id') && uid !== undefined && recurringMasterUids.has(uid);
      if (isAttachedException) {
        // Validate exception VEVENT structure fail-closed; actual emission happens when its master series iterates.
        validateEventDefinition(event);
        continue;
      }

      if (event.hasProperty('exrule')) {
        warnings.push(`skipped-unsupported-exrule:${uid ?? 'vevent'}`);
        continue;
      }

      const baseDef = validateEventDefinition(event);
      if (baseDef.skipped) continue;

      const isRecurring = event.hasProperty('rrule') || event.hasProperty('rdate');
      if (!isRecurring) {
        // Single event (still honor EXDATE if present on a single VEVENT).
        if (event.hasProperty('exdate')) {
          const singleEv = new ICAL.Event(event);
          if (!singleEv.iterator().next()) continue;
        }
        emitClippedOccurrence(
          baseDef.startInfo.stamp,
          baseDef.endStamp,
          baseDef.label,
          baseDef.isBusinessDayOverride,
          baseDef.kind,
          from,
          through,
          days,
          entries
        );
        continue;
      }

      // Bounded RRULE / RDATE expansion via ical.js Event.iterator().
      const eventRef = uid ?? baseDef.label;
      let icalEvent: InstanceType<typeof ICAL.Event>;
      try {
        icalEvent = new ICAL.Event(event);
      } catch {
        warnings.push(`skipped-malformed-rrule:${eventRef}`);
        continue;
      }

      const recTypes = icalEvent.getRecurrenceTypes() as Record<string, boolean>;
      if (recTypes.SECONDLY || recTypes.MINUTELY) {
        warnings.push(`skipped-subhourly-rrule:${eventRef}`);
        continue;
      }

      let iterator: ReturnType<InstanceType<typeof ICAL.Event>['iterator']>;
      try {
        iterator = icalEvent.iterator();
      } catch {
        warnings.push(`skipped-malformed-rrule:${eventRef}`);
        continue;
      }

      let steps = 0;
      let emittedOccurrences = 0;
      while (steps < MAX_RECURRENCE_ITERATION_STEPS) {
        let nextTime: InstanceType<typeof ICAL.Time> | null;
        try {
          nextTime = iterator.next();
        } catch {
          warnings.push(`skipped-malformed-rrule:${eventRef}`);
          break;
        }
        if (!nextTime) break;
        steps += 1;

        const occ = icalEvent.getOccurrenceDetails(nextTime);
        const occComp = occ.item.component;
        const isExceptionOccurrence = occComp !== event;

        if (isExceptionOccurrence) {
          const exDef = validateEventDefinition(occComp, baseDef.label);
          if (exDef.skipped) continue;
          const lastRelevantDate = exDef.endStamp ? exDef.endStamp.wall.slice(0, 10) : exDef.startInfo.stamp.date;
          if (lastRelevantDate < from || exDef.startInfo.stamp.date > through) {
            continue;
          }
          if (emittedOccurrences >= MAX_RECURRENCE_OCCURRENCES_PER_EVENT) {
            warnings.push(`recurrence-capped:${eventRef}:max-${MAX_RECURRENCE_OCCURRENCES_PER_EVENT}`);
            break;
          }
          emittedOccurrences += 1;
          emitClippedOccurrence(
            exDef.startInfo.stamp,
            exDef.endStamp,
            exDef.label,
            exDef.isBusinessDayOverride,
            exDef.kind,
            from,
            through,
            days,
            entries
          );
          continue;
        }

        const occStart = stampIcalTimeValue(
          occ.startDate,
          baseDef.startInfo.tzid,
          baseDef.startInfo.isUtc,
          businessTimeZone,
          clock,
          vtimezones,
          tzClockCache
        );
        if (occStart.date > stopAfterDate) {
          break;
        }

        let occEnd: AdapterTimeStamp | undefined;
        if (baseDef.endInfo) {
          occEnd = stampIcalTimeValue(
            occ.endDate,
            baseDef.endInfo.tzid,
            baseDef.endInfo.isUtc,
            businessTimeZone,
            clock,
            vtimezones,
            tzClockCache
          );
          validateEndAgainstStart(occStart, occEnd);
        } else if (baseDef.durationObj) {
          const computedOccEnd = occ.startDate.clone();
          computedOccEnd.addDuration(baseDef.durationObj);
          occEnd = stampIcalTimeValue(
            computedOccEnd,
            baseDef.startInfo.tzid,
            baseDef.startInfo.isUtc,
            businessTimeZone,
            clock,
            vtimezones,
            tzClockCache
          );
          validateEndAgainstStart(occStart, occEnd);
        }

        const lastRelevantDate = occEnd ? occEnd.wall.slice(0, 10) : occStart.date;
        if (lastRelevantDate < from || occStart.date > through) {
          continue;
        }

        if (emittedOccurrences >= MAX_RECURRENCE_OCCURRENCES_PER_EVENT) {
          warnings.push(`recurrence-capped:${eventRef}:max-${MAX_RECURRENCE_OCCURRENCES_PER_EVENT}`);
          break;
        }
        emittedOccurrences += 1;

        emitClippedOccurrence(
          occStart,
          occEnd,
          baseDef.label,
          baseDef.isBusinessDayOverride,
          baseDef.kind,
          from,
          through,
          days,
          entries
        );
      }

      if (steps >= MAX_RECURRENCE_ITERATION_STEPS) {
        warnings.push(`recurrence-iteration-limit:${eventRef}:max-${MAX_RECURRENCE_ITERATION_STEPS}`);
      }
    }

    days.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label) || a.kind.localeCompare(b.kind));
    entries.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.label.localeCompare(b.label));
    return Object.freeze({
      ok: true as const,
      days: Object.freeze(days),
      entries: Object.freeze(entries),
      ...(warnings.length > 0 ? { warnings: Object.freeze(warnings) } : {})
    });
  } catch (error) {
    if (error instanceof AdapterIcsParseError) {
      return { ok: false, reason: error.reason };
    }
    return { ok: false, reason: 'malformed-ics' };
  }
}
