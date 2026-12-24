import {
  ADAPTER_SDK_VERSION,
  type AdapterPlugin,
  type CalendarCandidate,
  type CalendarDayKind,
  type CalendarRole,
  type SemanticMapper,
  type SourceConnector
} from '@worknerve/contracts/adapter-sdk';

type JsonRecord = Readonly<Record<string, unknown>>;

const DATE_COMPACT_RE = /^(\d{4})(\d{2})(\d{2})$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_COMPACT_RE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/;
const VALID_ROLES = new Set<CalendarRole>([
  'public-statutory',
  'enterprise-workday',
  'enterprise-freeze',
  'enterprise-release',
  'personal-private'
]);
const VALID_STATUSES = new Set(['CANCELLED', 'TENTATIVE', 'CONFIRMED']);
const VALID_CLASSES = new Set(['PUBLIC', 'PRIVATE', 'CONFIDENTIAL']);
const RECURRENCE_PROPS = new Set(['RRULE', 'RDATE', 'EXDATE', 'EXRULE', 'RECURRENCE-ID']);

export type IcsParsedDay = Readonly<{ date: string; kind: CalendarDayKind; label: string }>;
export type IcsParsedEntry = Readonly<{ date: string; time?: string; label: string }>;

export type IcsFeedParseOptions = Readonly<{
  from: string;
  through: string;
  businessTimeZone: string;
  role: CalendarRole;
}>;

export type IcsFeedParseResult =
  | Readonly<{
      ok: true;
      days: readonly IcsParsedDay[];
      entries: readonly IcsParsedEntry[];
    }>
  | Readonly<{ ok: false; reason: string }>;

export type IcsFeedParser = (text: string, options: IcsFeedParseOptions) => IcsFeedParseResult;

export type ICalendarPluginOptions = Readonly<{
  parseFeed?: IcsFeedParser;
}>;

function asRecord(value: unknown): JsonRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function nextIsoDate(date: string): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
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

function formatWall(clock: Intl.DateTimeFormat, instantMs: number): string {
  return clock.format(instantMs).replace(' ', 'T');
}

function resolveZoneWallToUtc(isoWall: string, zoneClock: Intl.DateTimeFormat): number | undefined {
  const guess = Date.parse(`${isoWall}Z`);
  if (!Number.isFinite(guess)) return undefined;
  const wall1 = formatWall(zoneClock, guess);
  const offset1 = Date.parse(`${wall1}Z`) - guess;
  let instant = guess - offset1;
  const wall2 = formatWall(zoneClock, instant);
  if (wall2 !== isoWall) {
    const offset2 = Date.parse(`${wall2}Z`) - instant;
    instant = guess - offset2;
  }
  return formatWall(zoneClock, instant) === isoWall ? instant : undefined;
}

function unescapeIcsText(value: string): string {
  return value.replace(/\\([\\,;nN])/g, (_, ch: string) => {
    if (ch === 'n' || ch === 'N') return ' ';
    return ch;
  });
}

function classifyTokenKind(token: string): CalendarDayKind | undefined {
  const upper = token.trim().toUpperCase();
  if (!upper) return undefined;
  if (upper.includes('FREEZE') || upper.includes('封网') || upper.includes('禁发')) return 'freeze';
  if (upper.includes('RELEASE') || upper.includes('发版窗口') || upper.includes('发布窗口')) return 'release-window';
  if (upper.includes('WORKDAY') || upper.includes('调休上班') || upper.includes('补班')) return 'workday';
  if (upper.includes('HOLIDAY') || upper.includes('休假') || upper.includes('放假')) return 'holiday';
  return undefined;
}

function classifyDayKind(
  categories: readonly string[],
  summary: string,
  role: CalendarRole
): Readonly<{ ok: true; kind: CalendarDayKind } | { ok: false; reason: string }> {
  const categoryKinds = new Set<CalendarDayKind>();
  for (const raw of categories) {
    for (const part of raw.split(',')) {
      const k = classifyTokenKind(part);
      if (k) categoryKinds.add(k);
    }
  }
  if (categoryKinds.size > 1) {
    return { ok: false, reason: 'conflicting-categories' };
  }
  const fromCategory = categoryKinds.values().next().value;
  if (fromCategory) return { ok: true, kind: fromCategory };

  const fromSummary = classifyTokenKind(summary);
  if (fromSummary) return { ok: true, kind: fromSummary };

  if (role === 'enterprise-freeze') return { ok: true, kind: 'freeze' };
  if (role === 'enterprise-release') return { ok: true, kind: 'release-window' };
  if (role === 'enterprise-workday') return { ok: true, kind: 'workday' };
  return { ok: true, kind: 'holiday' };
}

type ParsedStamp = Readonly<{
  isDateOnly: boolean;
  wall: string;
  instant?: number;
  date: string;
  time: string;
}>;

function parseStampProperty(
  rawParams: readonly string[],
  propValue: string,
  businessTimeZone: string | undefined,
  targetClock: Intl.DateTimeFormat | undefined,
  tzClockCache: Map<string, Intl.DateTimeFormat | null>
): Readonly<{ ok: true; stamp: ParsedStamp } | { ok: false; reason: string }> {
  const params = new Map<string, string>();
  for (const param of rawParams) {
    const eq = param.indexOf('=');
    if (eq <= 0) return { ok: false, reason: 'malformed-ics-property' };
    const key = param.slice(0, eq).trim().toUpperCase();
    const val = param.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
    if (!key || !val || params.has(key)) return { ok: false, reason: 'malformed-ics-property' };
    params.set(key, val);
  }
  const valueParam = params.get('VALUE')?.toUpperCase();
  const tzid = params.get('TZID');
  if (valueParam && valueParam !== 'DATE' && valueParam !== 'DATE-TIME') {
    return { ok: false, reason: 'invalid-date-format' };
  }
  const isDateOnly = valueParam === 'DATE' ||
    (!valueParam && !tzid && DATE_COMPACT_RE.test(propValue));

  if (isDateOnly) {
    if (tzid) return { ok: false, reason: 'invalid-date-format' };
    const m = DATE_COMPACT_RE.exec(propValue);
    if (!m) return { ok: false, reason: 'invalid-date-format' };
    const date = `${m[1]}-${m[2]}-${m[3]}`;
    if (!isValidIsoDate(date)) return { ok: false, reason: 'invalid-date-format' };
    return {
      ok: true,
      stamp: Object.freeze({
        isDateOnly: true,
        wall: `${date}T00:00:00`,
        date,
        time: '00:00'
      })
    };
  }

  const m = DATETIME_COMPACT_RE.exec(propValue);
  if (!m) return { ok: false, reason: 'invalid-datetime-format' };
  const isUtc = m[7] === 'Z';
  if (tzid && isUtc) return { ok: false, reason: 'invalid-datetime-format' };
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  const parsedMs = Date.parse(`${iso}Z`);
  if (!Number.isFinite(parsedMs) || new Date(parsedMs).toISOString().slice(0, 19) !== iso) {
    return { ok: false, reason: 'invalid-datetime-format' };
  }

  let wall = iso;
  let instant: number | undefined;
  if (isUtc) {
    instant = parsedMs;
    if (targetClock) {
      wall = formatWall(targetClock, parsedMs);
    }
  } else if (tzid) {
    if (!businessTimeZone || tzid === businessTimeZone) {
      wall = iso;
    } else if (targetClock) {
      let tzClock = tzClockCache.get(tzid);
      if (tzClock === undefined) {
        tzClock = makeZoneClock(tzid) ?? null;
        tzClockCache.set(tzid, tzClock);
      }
      if (!tzClock) return { ok: false, reason: 'invalid-tzid' };
      const resolved = resolveZoneWallToUtc(iso, tzClock);
      if (resolved === undefined) return { ok: false, reason: 'invalid-datetime-format' };
      instant = resolved;
      wall = formatWall(targetClock, resolved);
    }
  }

  return {
    ok: true,
    stamp: Object.freeze({
      isDateOnly: false,
      wall,
      ...(instant !== undefined ? { instant } : {}),
      date: wall.slice(0, 10),
      time: wall.slice(11, 16)
    })
  };
}

/**
 * Strict, fail-closed pure-TS RFC 5545 VCALENDAR/VEVENT fallback parser for
 * full replace-window calendar feeds (public statutory, enterprise
 * freeze/workday/release-window, personal private).
 *
 * Host runtimes (e.g. DSH) should inject the full `ical.js`-backed parser via
 * `createICalendarPlugin({ parseFeed })`. Even when used standalone in pure
 * domain tests, this fallback validates real calendar dates, expands multi-day
 * exclusive DTEND, skips STATUS:CANCELLED and non-personal CLASS:PRIVATE /
 * CLASS:CONFIDENTIAL events, and rejects RRULE/RDATE/EXDATE fail-closed.
 */
export function parseStrictIcsWindow(
  text: string,
  options: Readonly<{ from: string; through: string; role: CalendarRole; businessTimeZone?: string }>
): IcsFeedParseResult {
  if (!isValidIsoDate(options.from) || !isValidIsoDate(options.through) || options.from > options.through) {
    return { ok: false, reason: 'invalid-window' };
  }
  if (!VALID_ROLES.has(options.role)) {
    return { ok: false, reason: 'invalid-calendar-role' };
  }
  const targetClock = options.businessTimeZone !== undefined
    ? makeZoneClock(options.businessTimeZone)
    : undefined;
  if (options.businessTimeZone !== undefined && !targetClock) {
    return { ok: false, reason: 'invalid-timezone' };
  }
  if (typeof text !== 'string' || text.length === 0 || text.length > 1_000_000 || /\r(?!\n)|\0/.test(text)) {
    return { ok: false, reason: 'invalid-ics-text' };
  }
  const lines = text.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter(l => l.length > 0);
  if (lines[0]?.toUpperCase() !== 'BEGIN:VCALENDAR' || lines.at(-1)?.toUpperCase() !== 'END:VCALENDAR') {
    return { ok: false, reason: 'unbalanced-vcalendar' };
  }

  const tzClockCache = new Map<string, Intl.DateTimeFormat | null>();
  const stack: string[] = [];
  let inEvent = false;
  let current: {
    dtstart?: ParsedStamp;
    dtend?: ParsedStamp;
    summary?: string;
    categories: string[];
    status?: string;
    classification?: string;
  } | undefined;
  const days: IcsParsedDay[] = [];
  const entries: IcsParsedEntry[] = [];

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper.startsWith('BEGIN:')) {
      const comp = upper.slice(6).trim();
      if (!comp) return { ok: false, reason: 'malformed-ics-property' };
      if (comp === 'VEVENT') {
        if (inEvent || stack.at(-1) !== 'VCALENDAR') return { ok: false, reason: 'nested-vevent' };
        inEvent = true;
        current = { categories: [] };
      }
      stack.push(comp);
      continue;
    }
    if (upper.startsWith('END:')) {
      const comp = upper.slice(4).trim();
      if (stack.pop() !== comp) return { ok: false, reason: 'mismatched-end-component' };
      if (comp === 'VEVENT' && current) {
        const isCancelled = current.status === 'CANCELLED';
        const isWithheldPrivate = options.role !== 'personal-private' &&
          current.classification !== undefined &&
          current.classification !== 'PUBLIC';

        if (!isCancelled && !isWithheldPrivate) {
          if (!current.dtstart || !current.summary) {
            return { ok: false, reason: 'incomplete-vevent' };
          }
          const start = current.dtstart;
          const end = current.dtend;
          if (end) {
            if (start.isDateOnly !== end.isDateOnly) {
              return { ok: false, reason: 'mismatched-dtend-type' };
            }
            const validRange = start.instant !== undefined && end.instant !== undefined
              ? end.instant > start.instant
              : end.wall > start.wall;
            if (!validRange) {
              return { ok: false, reason: 'invalid-dtend-range' };
            }
          }

          let kind: CalendarDayKind = 'holiday';
          const isBusinessDayOverride = start.isDateOnly &&
            options.role !== 'personal-private' &&
            current.status !== 'TENTATIVE';
          if (isBusinessDayOverride) {
            const classified = classifyDayKind(current.categories, current.summary, options.role);
            if (!classified.ok) return classified;
            kind = classified.kind;
          }

          // RFC 5545 DTEND is exclusive. Clip to [from, through] before expansion.
          for (
            let date = start.date < options.from ? options.from : start.date;
            date <= options.through && (end ? `${date}T00:00:00` < end.wall : date === start.date);
            date = nextIsoDate(date)
          ) {
            if (isBusinessDayOverride) {
              days.push(Object.freeze({ date, kind, label: current.summary }));
            } else {
              entries.push(Object.freeze(
                start.isDateOnly
                  ? { date, label: current.summary }
                  : { date, time: date === start.date ? start.time : '00:00', label: current.summary }
              ));
            }
            if (entries.length > 4096 || days.length > 1098) {
              return { ok: false, reason: 'window-limit-exceeded' };
            }
          }
        }
        inEvent = false;
        current = undefined;
      }
      continue;
    }

    // Only inspect direct VEVENT properties (ignore VALARM, VTIMEZONE/STANDARD/DAYLIGHT).
    if (!inEvent || !current || stack.at(-1) !== 'VEVENT') continue;

    const colon = line.indexOf(':');
    if (colon <= 0) return { ok: false, reason: 'malformed-ics-property' };
    const headerParts = line.slice(0, colon).split(';');
    const propName = headerParts[0]?.trim().toUpperCase();
    const rawParams = headerParts.slice(1);
    const propValue = line.slice(colon + 1).trim();

    if (!propName) return { ok: false, reason: 'malformed-ics-property' };

    if (RECURRENCE_PROPS.has(propName)) {
      return { ok: false, reason: 'unsupported-recurrence-in-fallback' };
    }
    if (propName === 'DURATION') {
      return { ok: false, reason: 'unsupported-duration-in-fallback' };
    }

    if (propName === 'DTSTART' || propName === 'DTEND') {
      if ((propName === 'DTSTART' && current.dtstart) || (propName === 'DTEND' && current.dtend)) {
        return { ok: false, reason: `duplicate-${propName.toLowerCase()}` };
      }
      const parsed = parseStampProperty(rawParams, propValue, options.businessTimeZone, targetClock, tzClockCache);
      if (!parsed.ok) return parsed;
      if (propName === 'DTSTART') current.dtstart = parsed.stamp;
      else current.dtend = parsed.stamp;
    } else if (propName === 'SUMMARY') {
      if (current.summary !== undefined) return { ok: false, reason: 'duplicate-summary' };
      const unescaped = unescapeIcsText(propValue).trim();
      if (!unescaped || unescaped.length > 160) return { ok: false, reason: 'invalid-summary' };
      current.summary = unescaped;
    } else if (propName === 'CATEGORIES') {
      current.categories.push(propValue);
    } else if (propName === 'STATUS') {
      const normalized = propValue.toUpperCase();
      if (current.status !== undefined || !VALID_STATUSES.has(normalized)) {
        return { ok: false, reason: 'invalid-status' };
      }
      current.status = normalized;
    } else if (propName === 'CLASS') {
      const normalized = propValue.toUpperCase();
      if (current.classification !== undefined || !VALID_CLASSES.has(normalized)) {
        return { ok: false, reason: 'invalid-class' };
      }
      current.classification = normalized;
    }
  }

  if (stack.length !== 0) return { ok: false, reason: 'unclosed-component' };
  days.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label) || a.kind.localeCompare(b.kind));
  entries.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.label.localeCompare(b.label));
  return Object.freeze({ ok: true as const, days: Object.freeze(days), entries: Object.freeze(entries) });
}

/**
 * Official public iCalendar plugin (ADR-0005 Step 2).
 * Serves three calendar roles identically through one contract:
 * - Auth-C public statutory holidays
 * - Auth-A/C enterprise freeze/workday/release-window calendars
 * - Auth-A personal private .ics subscriptions (local config only, never in shared artifact)
 *
 * Host runtimes inject an audited RFC 5545 parser (e.g. `parseIcsWithIcalJs`)
 * via `options.parseFeed`; pure-domain callers default to `parseStrictIcsWindow`.
 */
export function createICalendarPlugin(options?: ICalendarPluginOptions): AdapterPlugin {
  const parseFeed: IcsFeedParser = options?.parseFeed ?? parseStrictIcsWindow;
  return Object.freeze({
    manifest: Object.freeze({
      pluginId: 'public.ical',
      pluginVersion: '1.0.0',
      protocolVersion: '1.0.0-rc.2',
      sdkVersion: ADAPTER_SDK_VERSION,
      readOnly: true as const,
      supportedAuthModes: Object.freeze(['public', 'token'] as const),
      operations: Object.freeze([
        { key: 'calendar.feed.read', method: 'ICAL' as const, readOnly: true as const, description: 'Read complete iCalendar feed for replace-window' }
      ]),
      capabilities: Object.freeze([
        {
          key: 'calendar.read',
          streamKey: 'calendar',
          dependsOn: Object.freeze([]),
          modes: Object.freeze(['replace-window'] as const),
          cursorContractVersion: 'ical-window/1',
          operationKeys: Object.freeze(['calendar.feed.read'])
        },
        {
          key: 'calendar.subscribe',
          streamKey: 'calendar',
          dependsOn: Object.freeze(['calendar.read']),
          modes: Object.freeze(['replace-window'] as const),
          cursorContractVersion: 'ical-window/1',
          operationKeys: Object.freeze(['calendar.feed.read'])
        }
      ]),
      mapperVersion: 'ical-window-map/1'
    }),
    connector: Object.freeze<SourceConnector>({
      async check(ctx, port) {
        const res = await port.read('calendar.feed.read', { probe: true }, ctx.signal);
        if (!res.ok) return res;
        const text = typeof res.value === 'string' ? res.value : asString(asRecord(res.value)?.text);
        if (!text || !text.includes('BEGIN:VCALENDAR') || !text.includes('END:VCALENDAR')) {
          return { ok: false, error: { code: 'invalid-data', message: 'Incomplete or non-VCALENDAR feed' } };
        }
        return { ok: true, value: Object.freeze({ status: 'ok' }) };
      },
      async readPage(ctx, req, port) {
        const from = asString(req.query.from);
        const through = asString(req.query.through);
        const businessTimeZone = asString(req.query.businessTimeZone) ?? 'Asia/Shanghai';
        const rawRole = asString(req.query.calendarRole) as CalendarRole | undefined;
        const calendarRole: CalendarRole = rawRole && VALID_ROLES.has(rawRole) ? rawRole : 'public-statutory';
        if (!from || !through || from > through) {
          return { ok: false, error: { code: 'invalid-data', message: 'Valid from/through window required' } };
        }
        const res = await port.read('calendar.feed.read', { from, through }, ctx.signal);
        if (!res.ok) return res;
        const payload = asRecord(res.value);
        const text = typeof res.value === 'string' ? res.value : asString(payload?.text);
        const revision = typeof payload?.revision === 'number' && Number.isSafeInteger(payload.revision)
          ? payload.revision : 1;
        if (!text) {
          return { ok: false, error: { code: 'invalid-data', message: 'Empty iCalendar payload' } };
        }
        const parsed = parseFeed(text, { from, through, businessTimeZone, role: calendarRole });
        if (!parsed.ok) {
          return { ok: false, error: { code: 'inconsistent-page', message: `Rejected malformed iCalendar: ${parsed.reason}` } };
        }
        return {
          ok: true,
          value: Object.freeze({
            observations: Object.freeze([
              Object.freeze({
                source: Object.freeze({
                  sourceInstanceId: ctx.sourceInstanceId,
                  resourceType: 'ical.window',
                  externalId: `${ctx.sourceInstanceId}:${from}:${through}`,
                  revision: String(revision)
                }),
                record: Object.freeze({
                  calendarRole,
                  businessTimeZone,
                  from,
                  through,
                  revision,
                  days: parsed.days,
                  entries: parsed.entries
                })
              })
            ]),
            coverage: 'complete',
            candidateCheckpoint: `ical:${ctx.sourceInstanceId}:${revision}`
          })
        };
      }
    }),
    mapper: Object.freeze<SemanticMapper>({
      map(input) {
        const calendars: CalendarCandidate[] = [];
        for (const obs of input.observations) {
          const rec = asRecord(obs.record);
          if (!rec) continue;
          const calendarRole = asString(rec.calendarRole) as CalendarRole | undefined;
          const businessTimeZone = asString(rec.businessTimeZone);
          const from = asString(rec.from);
          const through = asString(rec.through);
          const revision = typeof rec.revision === 'number' ? rec.revision : 1;
          if (!calendarRole || !businessTimeZone || !from || !through) continue;
          const days = Array.isArray(rec.days) ? rec.days : [];
          const entries = Array.isArray(rec.entries) ? rec.entries : [];
          calendars.push(Object.freeze({
            kind: 'calendar.window',
            id: `${input.sourceInstanceId}:${from}:${through}`,
            calendarRole,
            businessTimeZone,
            from,
            through,
            mode: 'replace-window',
            coverage: 'complete',
            revision,
            observedAt: input.observedAt,
            days: Object.freeze(days as CalendarCandidate['days']),
            ...(entries.length > 0 ? { entries: Object.freeze(entries as NonNullable<CalendarCandidate['entries']>) } : {}),
            source: obs.source,
            groupKey: 'calendar-window'
          }));
        }
        return Object.freeze({ calendars: Object.freeze(calendars) });
      }
    })
  });
}
