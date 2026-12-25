import {
  ADAPTER_SDK_VERSION,
  type AdapterPlugin,
  type CalendarCandidate,
  type CalendarDayKind,
  type CalendarRole,
  type MappingDiagnostic,
  type SemanticMapper,
  type SourceConnector
} from '@worknerve/contracts/adapter-sdk';

type JsonRecord = Readonly<Record<string, unknown>>;

const DATE_COMPACT_RE = /^(\d{4})(\d{2})(\d{2})$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATETIME_COMPACT_RE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/;
const DURATION_RE = /^([+-])?P(?:(\d+)W|(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?)$/i;
const BYDAY_TOKEN_RE = /^([+-]?\d{1,2})?(SU|MO|TU|WE|TH|FR|SA)$/i;
const MAX_RRULE_OCCURRENCES = 120;
const MAX_RRULE_SCAN_STEPS = 4000;

const VALID_ROLES = new Set<CalendarRole>([
  'public-statutory',
  'enterprise-workday',
  'enterprise-freeze',
  'enterprise-release',
  'personal-private'
]);
const VALID_STATUSES = new Set(['CANCELLED', 'TENTATIVE', 'CONFIRMED']);
const VALID_CLASSES = new Set(['PUBLIC', 'PRIVATE', 'CONFIDENTIAL']);
const WEEKDAY_INDEX: Readonly<Record<string, number>> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6
};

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
      warnings?: readonly string[];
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

function addIsoDays(date: string, deltaDays: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function nextIsoDate(date: string): string {
  return addIsoDays(date, 1);
}

function daysInUtcMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

function weekdayOfIsoDate(date: string): number {
  return new Date(Date.parse(`${date}T00:00:00Z`)).getUTCDay();
}

function formatTwo(num: number): string {
  return String(num).padStart(2, '0');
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

type ParsedDuration = Readonly<{
  totalMs: number;
  wholeDays?: number;
}>;

function parseIcsDuration(raw: string): Readonly<{ ok: true; duration: ParsedDuration } | { ok: false; reason: string }> {
  const trimmed = raw.trim();
  const match = DURATION_RE.exec(trimmed);
  if (!match) return { ok: false, reason: 'invalid-duration-format' };
  if (match[1] === '-') return { ok: false, reason: 'invalid-dtend-range' };
  const weeks = match[2] ? Number(match[2]) : 0;
  const days = match[3] ? Number(match[3]) : 0;
  const hours = match[4] ? Number(match[4]) : 0;
  const minutes = match[5] ? Number(match[5]) : 0;
  const seconds = match[6] ? Number(match[6]) : 0;
  if (!match[2] && !match[3] && !match[4] && !match[5] && !match[6]) {
    return { ok: false, reason: 'invalid-duration-format' };
  }
  const totalSeconds = (weeks * 7 + days) * 86_400 + hours * 3600 + minutes * 60 + seconds;
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
    return { ok: false, reason: 'invalid-dtend-range' };
  }
  const totalMs = totalSeconds * 1000;
  const wholeDays = totalSeconds % 86_400 === 0 ? totalSeconds / 86_400 : undefined;
  return {
    ok: true,
    duration: Object.freeze({
      totalMs,
      ...(wholeDays !== undefined ? { wholeDays } : {})
    })
  };
}

function computeEndFromDuration(
  start: ParsedStamp,
  duration: ParsedDuration,
  targetClock: Intl.DateTimeFormat | undefined
): Readonly<{ ok: true; end: ParsedStamp } | { ok: false; reason: string }> {
  if (start.isDateOnly) {
    if (duration.wholeDays === undefined || duration.wholeDays <= 0) {
      return { ok: false, reason: 'mismatched-duration-type' };
    }
    const endDate = addIsoDays(start.date, duration.wholeDays);
    return {
      ok: true,
      end: Object.freeze({
        isDateOnly: true,
        wall: `${endDate}T00:00:00`,
        date: endDate,
        time: '00:00'
      })
    };
  }

  if (start.instant !== undefined) {
    const endInstant = start.instant + duration.totalMs;
    const endWall = targetClock
      ? formatWall(targetClock, endInstant)
      : new Date(endInstant).toISOString().slice(0, 19);
    return {
      ok: true,
      end: Object.freeze({
        isDateOnly: false,
        wall: endWall,
        instant: endInstant,
        date: endWall.slice(0, 10),
        time: endWall.slice(11, 16)
      })
    };
  }

  if (targetClock) {
    const startUtc = resolveZoneWallToUtc(start.wall, targetClock);
    if (startUtc !== undefined) {
      const endInstant = startUtc + duration.totalMs;
      const endWall = formatWall(targetClock, endInstant);
      return {
        ok: true,
        end: Object.freeze({
          isDateOnly: false,
          wall: endWall,
          instant: endInstant,
          date: endWall.slice(0, 10),
          time: endWall.slice(11, 16)
        })
      };
    }
  }

  const startWallMs = Date.parse(`${start.wall}Z`);
  if (!Number.isFinite(startWallMs)) return { ok: false, reason: 'invalid-datetime-format' };
  const endWall = new Date(startWallMs + duration.totalMs).toISOString().slice(0, 19);
  return {
    ok: true,
    end: Object.freeze({
      isDateOnly: false,
      wall: endWall,
      date: endWall.slice(0, 10),
      time: endWall.slice(11, 16)
    })
  };
}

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

function parseStampListProperty(
  rawParams: readonly string[],
  propValue: string,
  businessTimeZone: string | undefined,
  targetClock: Intl.DateTimeFormat | undefined,
  tzClockCache: Map<string, Intl.DateTimeFormat | null>
): Readonly<{ ok: true; stamps: readonly ParsedStamp[] } | { ok: false; reason: string }> {
  const parts = propValue.split(',').map(p => p.trim()).filter(Boolean);
  if (parts.length === 0) return { ok: false, reason: 'malformed-ics-property' };
  const stamps: ParsedStamp[] = [];
  for (const part of parts) {
    const parsed = parseStampProperty(rawParams, part, businessTimeZone, targetClock, tzClockCache);
    if (!parsed.ok) return parsed;
    stamps.push(parsed.stamp);
  }
  return { ok: true, stamps: Object.freeze(stamps) };
}

type ByDaySpec = Readonly<{ ordinal?: number; weekday: number }>;

type ParsedRRule = Readonly<{
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  count?: number;
  untilWall?: string;
  untilDate?: string;
  byDay?: readonly ByDaySpec[];
  byMonthDay?: readonly number[];
  byMonth?: readonly number[];
  wkst: number;
}>;

const SUPPORTED_RRULE_KEYS = new Set([
  'FREQ',
  'INTERVAL',
  'COUNT',
  'UNTIL',
  'BYDAY',
  'BYMONTHDAY',
  'BYMONTH',
  'WKST'
]);

function parseRRuleSpec(
  rawRule: string,
  businessTimeZone: string | undefined,
  targetClock: Intl.DateTimeFormat | undefined,
  tzClockCache: Map<string, Intl.DateTimeFormat | null>
): Readonly<{ ok: true; rule: ParsedRRule } | { ok: false; skipWarning: string }> {
  const tokens = rawRule.split(';').map(t => t.trim()).filter(Boolean);
  if (tokens.length === 0) return { ok: false, skipWarning: 'skipped-empty-rrule' };

  const kv = new Map<string, string>();
  for (const tok of tokens) {
    const eq = tok.indexOf('=');
    if (eq <= 0) return { ok: false, skipWarning: `skipped-malformed-rrule:${tok.slice(0, 32)}` };
    const k = tok.slice(0, eq).trim().toUpperCase();
    const v = tok.slice(eq + 1).trim();
    if (!k || !v || kv.has(k)) return { ok: false, skipWarning: `skipped-malformed-rrule:${k}` };
    if (!SUPPORTED_RRULE_KEYS.has(k)) {
      return { ok: false, skipWarning: `skipped-exotic-rrule-key:${k}` };
    }
    kv.set(k, v);
  }

  const freqRaw = kv.get('FREQ')?.toUpperCase();
  if (freqRaw !== 'DAILY' && freqRaw !== 'WEEKLY' && freqRaw !== 'MONTHLY' && freqRaw !== 'YEARLY') {
    return { ok: false, skipWarning: `skipped-unsupported-rrule-freq:${freqRaw ?? 'missing'}` };
  }

  let interval = 1;
  if (kv.has('INTERVAL')) {
    const n = Number(kv.get('INTERVAL'));
    if (!Number.isSafeInteger(n) || n < 1 || n > 1000) {
      return { ok: false, skipWarning: 'skipped-invalid-rrule-interval' };
    }
    interval = n;
  }

  let count: number | undefined;
  if (kv.has('COUNT')) {
    const n = Number(kv.get('COUNT'));
    if (!Number.isSafeInteger(n) || n < 1) {
      return { ok: false, skipWarning: 'skipped-invalid-rrule-count' };
    }
    count = n;
  }

  let untilWall: string | undefined;
  let untilDate: string | undefined;
  if (kv.has('UNTIL')) {
    const untilRaw = kv.get('UNTIL')!;
    const parsedUntil = parseStampProperty([], untilRaw, businessTimeZone, targetClock, tzClockCache);
    if (!parsedUntil.ok) {
      return { ok: false, skipWarning: 'skipped-invalid-rrule-until' };
    }
    untilDate = parsedUntil.stamp.date;
    untilWall = parsedUntil.stamp.isDateOnly ? `${parsedUntil.stamp.date}T23:59:59` : parsedUntil.stamp.wall;
  }

  let byDay: ByDaySpec[] | undefined;
  if (kv.has('BYDAY')) {
    byDay = [];
    for (const part of kv.get('BYDAY')!.split(',')) {
      const m = BYDAY_TOKEN_RE.exec(part.trim());
      if (!m) return { ok: false, skipWarning: `skipped-unsupported-rrule-byday:${part.trim()}` };
      const ord = m[1] !== undefined ? Number(m[1]) : undefined;
      if (ord !== undefined && (ord === 0 || ord < -53 || ord > 53)) {
        return { ok: false, skipWarning: `skipped-invalid-rrule-byday:${part.trim()}` };
      }
      if (ord !== undefined && (freqRaw === 'DAILY' || freqRaw === 'WEEKLY')) {
        return { ok: false, skipWarning: `skipped-ordinal-byday-in-${freqRaw.toLowerCase()}` };
      }
      byDay.push(Object.freeze({
        ...(ord !== undefined ? { ordinal: ord } : {}),
        weekday: WEEKDAY_INDEX[m[2].toUpperCase()]
      }));
    }
  }

  let byMonthDay: number[] | undefined;
  if (kv.has('BYMONTHDAY')) {
    byMonthDay = [];
    for (const part of kv.get('BYMONTHDAY')!.split(',')) {
      const n = Number(part.trim());
      if (!Number.isSafeInteger(n) || n === 0 || n < -31 || n > 31) {
        return { ok: false, skipWarning: `skipped-invalid-rrule-bymonthday:${part.trim()}` };
      }
      byMonthDay.push(n);
    }
  }

  let byMonth: number[] | undefined;
  if (kv.has('BYMONTH')) {
    byMonth = [];
    for (const part of kv.get('BYMONTH')!.split(',')) {
      const n = Number(part.trim());
      if (!Number.isSafeInteger(n) || n < 1 || n > 12) {
        return { ok: false, skipWarning: `skipped-invalid-rrule-bymonth:${part.trim()}` };
      }
      byMonth.push(n);
    }
  }

  let wkst = 1; // MO default per RFC 5545
  if (kv.has('WKST')) {
    const w = WEEKDAY_INDEX[kv.get('WKST')!.toUpperCase()];
    if (w === undefined) return { ok: false, skipWarning: 'skipped-invalid-rrule-wkst' };
    wkst = w;
  }

  return {
    ok: true,
    rule: Object.freeze({
      freq: freqRaw,
      interval,
      ...(count !== undefined ? { count } : {}),
      ...(untilWall !== undefined ? { untilWall } : {}),
      ...(untilDate !== undefined ? { untilDate } : {}),
      ...(byDay ? { byDay: Object.freeze(byDay) } : {}),
      ...(byMonthDay ? { byMonthDay: Object.freeze(byMonthDay) } : {}),
      ...(byMonth ? { byMonth: Object.freeze(byMonth) } : {}),
      wkst
    })
  };
}

function resolveMonthlyCandidateDates(
  year: number,
  month1To12: number,
  startDayOfMonth: number,
  rule: ParsedRRule
): readonly string[] {
  const maxDay = daysInUtcMonth(year, month1To12);
  const ym = `${String(year).padStart(4, '0')}-${formatTwo(month1To12)}`;

  let candidates: string[] = [];
  if (rule.byMonthDay && rule.byMonthDay.length > 0) {
    for (const md of rule.byMonthDay) {
      const resolved = md > 0 ? md : maxDay + 1 + md;
      if (resolved >= 1 && resolved <= maxDay) {
        candidates.push(`${ym}-${formatTwo(resolved)}`);
      }
    }
  } else if (rule.byDay && rule.byDay.length > 0) {
    const allDaysInMonth: Array<{ date: string; weekday: number }> = [];
    for (let d = 1; d <= maxDay; d += 1) {
      const iso = `${ym}-${formatTwo(d)}`;
      allDaysInMonth.push({ date: iso, weekday: weekdayOfIsoDate(iso) });
    }
    for (const spec of rule.byDay) {
      const matching = allDaysInMonth.filter(x => x.weekday === spec.weekday);
      if (spec.ordinal === undefined) {
        for (const m of matching) candidates.push(m.date);
      } else if (spec.ordinal > 0) {
        const hit = matching[spec.ordinal - 1];
        if (hit) candidates.push(hit.date);
      } else {
        const hit = matching[matching.length + spec.ordinal];
        if (hit) candidates.push(hit.date);
      }
    }
  } else {
    if (startDayOfMonth <= maxDay) {
      candidates.push(`${ym}-${formatTwo(startDayOfMonth)}`);
    }
  }

  if (rule.byMonthDay && rule.byMonthDay.length > 0 && rule.byDay && rule.byDay.length > 0) {
    const allowedWeekdays = new Set(rule.byDay.map(b => b.weekday));
    candidates = candidates.filter(d => allowedWeekdays.has(weekdayOfIsoDate(d)));
  }

  return [...new Set(candidates)].sort();
}

function expandBoundedRRuleDates(
  start: ParsedStamp,
  rule: ParsedRRule,
  throughDate: string
): Readonly<{ dates: readonly string[]; capped: boolean }> {
  const startYear = Number(start.date.slice(0, 4));
  const startMonth = Number(start.date.slice(5, 7));
  const startDay = Number(start.date.slice(8, 10));
  const timeSuffix = start.wall.slice(10); // T00:00:00 or THH:mm:ss

  const results: string[] = [];
  let totalGenerated = 0;
  let capped = false;
  let steps = 0;

  const admitDate = (candidateDate: string): 'ok' | 'stop' => {
    if (candidateDate < start.date) return 'ok';
    const candidateWall = `${candidateDate}${timeSuffix}`;
    if (rule.untilWall && candidateWall > rule.untilWall) return 'stop';
    if (rule.untilDate && start.isDateOnly && candidateDate > rule.untilDate) return 'stop';
    totalGenerated += 1;
    if (rule.count !== undefined && totalGenerated > rule.count) return 'stop';
    if (candidateDate > throughDate) return 'stop';
    if (results.length >= MAX_RRULE_OCCURRENCES) {
      capped = true;
      return 'stop';
    }
    results.push(candidateDate);
    if (rule.count !== undefined && totalGenerated >= rule.count) return 'stop';
    return 'ok';
  };

  if (rule.freq === 'DAILY') {
    let cursor = start.date;
    while (steps < MAX_RRULE_SCAN_STEPS && cursor <= throughDate) {
      steps += 1;
      const monthNum = Number(cursor.slice(5, 7));
      const monthOk = !rule.byMonth || rule.byMonth.includes(monthNum);
      const dayOk = !rule.byDay || rule.byDay.some(b => b.weekday === weekdayOfIsoDate(cursor));
      const mdNum = Number(cursor.slice(8, 10));
      const mdOk = !rule.byMonthDay || rule.byMonthDay.includes(mdNum);
      if (monthOk && dayOk && mdOk) {
        if (admitDate(cursor) === 'stop') break;
      } else if (rule.untilDate && cursor > rule.untilDate) {
        break;
      }
      cursor = addIsoDays(cursor, rule.interval);
    }
  } else if (rule.freq === 'WEEKLY') {
    const startDow = weekdayOfIsoDate(start.date);
    const offsetFromWkst = (startDow - rule.wkst + 7) % 7;
    let weekStart = addIsoDays(start.date, -offsetFromWkst);
    const targetWeekdays = rule.byDay && rule.byDay.length > 0
      ? [...new Set(rule.byDay.map(b => b.weekday))]
      : [startDow];

    outerWeekly: while (steps < MAX_RRULE_SCAN_STEPS && weekStart <= throughDate) {
      steps += 1;
      const weekDates: string[] = [];
      for (let offset = 0; offset < 7; offset += 1) {
        const d = addIsoDays(weekStart, offset);
        if (targetWeekdays.includes(weekdayOfIsoDate(d))) {
          const monthNum = Number(d.slice(5, 7));
          if (!rule.byMonth || rule.byMonth.includes(monthNum)) {
            weekDates.push(d);
          }
        }
      }
      weekDates.sort();
      for (const d of weekDates) {
        if (admitDate(d) === 'stop') break outerWeekly;
      }
      weekStart = addIsoDays(weekStart, 7 * rule.interval);
    }
  } else if (rule.freq === 'MONTHLY') {
    let year = startYear;
    let month = startMonth;
    outerMonthly: while (steps < MAX_RRULE_SCAN_STEPS) {
      steps += 1;
      const firstOfMonth = `${String(year).padStart(4, '0')}-${formatTwo(month)}-01`;
      if (firstOfMonth > throughDate) break;
      if (!rule.byMonth || rule.byMonth.includes(month)) {
        const cands = resolveMonthlyCandidateDates(year, month, startDay, rule);
        for (const d of cands) {
          if (admitDate(d) === 'stop') break outerMonthly;
        }
      }
      const totalMonths = (year * 12 + (month - 1)) + rule.interval;
      year = Math.floor(totalMonths / 12);
      month = (totalMonths % 12) + 1;
      if (year > 2100) break;
    }
  } else if (rule.freq === 'YEARLY') {
    let year = startYear;
    const months = rule.byMonth && rule.byMonth.length > 0
      ? [...new Set(rule.byMonth)].sort((a, b) => a - b)
      : [startMonth];
    outerYearly: while (steps < MAX_RRULE_SCAN_STEPS && year <= 2100) {
      steps += 1;
      if (`${String(year).padStart(4, '0')}-01-01` > throughDate) break;
      for (const m of months) {
        const cands = resolveMonthlyCandidateDates(year, m, startDay, rule);
        for (const d of cands) {
          if (admitDate(d) === 'stop') break outerYearly;
        }
      }
      year += rule.interval;
    }
  }

  if (steps >= MAX_RRULE_SCAN_STEPS) {
    capped = true;
  }
  return Object.freeze({ dates: Object.freeze(results), capped });
}

function shiftOccurrenceStamp(
  baseStart: ParsedStamp,
  occurrenceDate: string,
  durationMs: number | undefined,
  spanDays: number,
  targetClock: Intl.DateTimeFormat | undefined
): Readonly<{ start: ParsedStamp; end?: ParsedStamp }> {
  const occWall = `${occurrenceDate}${baseStart.wall.slice(10)}`;
  let occInstant: number | undefined;
  if (!baseStart.isDateOnly && targetClock) {
    occInstant = resolveZoneWallToUtc(occWall, targetClock);
  } else if (!baseStart.isDateOnly && baseStart.instant !== undefined) {
    const deltaDays = Math.round(
      (Date.parse(`${occurrenceDate}T00:00:00Z`) - Date.parse(`${baseStart.date}T00:00:00Z`)) / 86_400_000
    );
    occInstant = baseStart.instant + deltaDays * 86_400_000;
  }

  const occStart: ParsedStamp = Object.freeze({
    isDateOnly: baseStart.isDateOnly,
    wall: occWall,
    ...(occInstant !== undefined ? { instant: occInstant } : {}),
    date: occurrenceDate,
    time: baseStart.time
  });

  if (baseStart.isDateOnly) {
    if (spanDays <= 0) return { start: occStart };
    const endDate = addIsoDays(occurrenceDate, spanDays);
    return {
      start: occStart,
      end: Object.freeze({
        isDateOnly: true,
        wall: `${endDate}T00:00:00`,
        date: endDate,
        time: '00:00'
      })
    };
  }

  if (durationMs === undefined || durationMs <= 0) {
    return { start: occStart };
  }

  const computed = computeEndFromDuration(occStart, { totalMs: durationMs }, targetClock);
  return computed.ok ? { start: occStart, end: computed.end } : { start: occStart };
}

/**
 * Strict pure-TS RFC 5545 VCALENDAR/VEVENT parser for full replace-window
 * calendar feeds (public statutory, enterprise freeze/workday/release-window,
 * personal private).
 *
 * Supports `DURATION`, bounded `RRULE` expansion (capped at 120 occurrences per
 * event within the query window), `EXDATE`, `RDATE`, and `RECURRENCE-ID`, while
 * gracefully skipping exotic unsupported recurrence rules with an explicit
 * `warnings` entry instead of aborting the entire `.ics` feed.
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
    duration?: ParsedDuration;
    rrule?: string;
    exdates: ParsedStamp[];
    rdates: ParsedStamp[];
    hasExrule?: boolean;
    summary?: string;
    categories: string[];
    status?: string;
    classification?: string;
  } | undefined;
  const days: IcsParsedDay[] = [];
  const entries: IcsParsedEntry[] = [];
  const warnings: string[] = [];

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper.startsWith('BEGIN:')) {
      const comp = upper.slice(6).trim();
      if (!comp) return { ok: false, reason: 'malformed-ics-property' };
      if (comp === 'VEVENT') {
        if (inEvent || stack.at(-1) !== 'VCALENDAR') return { ok: false, reason: 'nested-vevent' };
        inEvent = true;
        current = { categories: [], exdates: [], rdates: [] };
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
          if (current.dtend && current.duration) {
            return { ok: false, reason: 'conflicting-dtend-and-duration' };
          }
          const start = current.dtstart;
          let end = current.dtend;
          if (!end && current.duration) {
            const computedEnd = computeEndFromDuration(start, current.duration, targetClock);
            if (!computedEnd.ok) return computedEnd;
            end = computedEnd.end;
          }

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

          if (current.hasExrule) {
            warnings.push(`skipped-deprecated-exrule:${current.summary}`);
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

          const spanDays = start.isDateOnly && end
            ? Math.max(
                1,
                Math.round(
                  (Date.parse(`${end.date}T00:00:00Z`) - Date.parse(`${start.date}T00:00:00Z`)) / 86_400_000
                )
              )
            : 0;
          const durationMs = !start.isDateOnly && end
            ? (start.instant !== undefined && end.instant !== undefined
                ? end.instant - start.instant
                : Date.parse(`${end.wall}Z`) - Date.parse(`${start.wall}Z`))
            : undefined;

          const exdateSet = new Set(
            current.exdates.map(ex => (start.isDateOnly ? ex.date : ex.wall))
          );

          const occurrences: Array<{ start: ParsedStamp; end?: ParsedStamp }> = [];
          if (current.rrule !== undefined) {
            const parsedRule = parseRRuleSpec(current.rrule, options.businessTimeZone, targetClock, tzClockCache);
            if (!parsedRule.ok) {
              warnings.push(`${parsedRule.skipWarning}:${current.summary}`);
            } else {
              const expanded = expandBoundedRRuleDates(start, parsedRule.rule, options.through);
              if (expanded.capped) {
                warnings.push(`rrule-occurrence-cap-${MAX_RRULE_OCCURRENCES}:${current.summary}`);
              }
              for (const occDate of expanded.dates) {
                const occKey = start.isDateOnly ? occDate : `${occDate}${start.wall.slice(10)}`;
                if (exdateSet.has(occKey) || exdateSet.has(occDate)) continue;
                occurrences.push(
                  shiftOccurrenceStamp(start, occDate, durationMs, spanDays, targetClock)
                );
              }
            }
          } else {
            const singleKey = start.isDateOnly ? start.date : start.wall;
            if (!exdateSet.has(singleKey) && !exdateSet.has(start.date)) {
              occurrences.push({ start, ...(end ? { end } : {}) });
            }
          }

          for (const rdate of current.rdates) {
            if (occurrences.length >= MAX_RRULE_OCCURRENCES) break;
            const rKey = start.isDateOnly ? rdate.date : rdate.wall;
            if (exdateSet.has(rKey) || exdateSet.has(rdate.date)) continue;
            occurrences.push(
              shiftOccurrenceStamp(rdate, rdate.date, durationMs, spanDays, targetClock)
            );
          }

          const summaryLabel = current.summary;
          for (const occ of occurrences) {
            const occStart = occ.start;
            const occEnd = occ.end;
            // RFC 5545 DTEND is exclusive. Clip to [from, through] before expansion.
            for (
              let date = occStart.date < options.from ? options.from : occStart.date;
              date <= options.through && (occEnd ? `${date}T00:00:00` < occEnd.wall : date === occStart.date);
              date = nextIsoDate(date)
            ) {
              if (isBusinessDayOverride) {
                days.push(Object.freeze({ date, kind, label: summaryLabel }));
              } else {
                entries.push(Object.freeze(
                  occStart.isDateOnly
                    ? { date, label: summaryLabel }
                    : { date, time: date === occStart.date ? occStart.time : '00:00', label: summaryLabel }
                ));
              }
              if (entries.length > 4096 || days.length > 1098) {
                return { ok: false, reason: 'window-limit-exceeded' };
              }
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

    if (propName === 'DTSTART' || propName === 'DTEND') {
      if ((propName === 'DTSTART' && current.dtstart) || (propName === 'DTEND' && current.dtend)) {
        return { ok: false, reason: `duplicate-${propName.toLowerCase()}` };
      }
      const parsed = parseStampProperty(rawParams, propValue, options.businessTimeZone, targetClock, tzClockCache);
      if (!parsed.ok) return parsed;
      if (propName === 'DTSTART') current.dtstart = parsed.stamp;
      else current.dtend = parsed.stamp;
    } else if (propName === 'DURATION') {
      if (current.duration !== undefined) return { ok: false, reason: 'duplicate-duration' };
      const parsedDur = parseIcsDuration(propValue);
      if (!parsedDur.ok) return parsedDur;
      current.duration = parsedDur.duration;
    } else if (propName === 'RRULE') {
      if (current.rrule !== undefined) return { ok: false, reason: 'duplicate-rrule' };
      current.rrule = propValue;
    } else if (propName === 'EXDATE') {
      const parsedEx = parseStampListProperty(rawParams, propValue, options.businessTimeZone, targetClock, tzClockCache);
      if (!parsedEx.ok) return parsedEx;
      current.exdates.push(...parsedEx.stamps);
    } else if (propName === 'RDATE') {
      const parsedRd = parseStampListProperty(rawParams, propValue, options.businessTimeZone, targetClock, tzClockCache);
      if (!parsedRd.ok) return parsedRd;
      current.rdates.push(...parsedRd.stamps);
    } else if (propName === 'EXRULE') {
      current.hasExrule = true;
    } else if (propName === 'RECURRENCE-ID') {
      const parsedRecId = parseStampProperty(rawParams, propValue, options.businessTimeZone, targetClock, tzClockCache);
      if (!parsedRecId.ok) return parsedRecId;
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

  const dedupedDays = new Map<string, IcsParsedDay>();
  for (const d of days) {
    const k = `${d.date}|${d.kind}|${d.label}`;
    if (!dedupedDays.has(k)) dedupedDays.set(k, d);
  }
  const dedupedEntries = new Map<string, IcsParsedEntry>();
  for (const e of entries) {
    const k = `${e.date}|${e.time ?? ''}|${e.label}`;
    if (!dedupedEntries.has(k)) dedupedEntries.set(k, e);
  }

  const sortedDays = [...dedupedDays.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label) || a.kind.localeCompare(b.kind)
  );
  const sortedEntries = [...dedupedEntries.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.label.localeCompare(b.label)
  );

  return Object.freeze({
    ok: true as const,
    days: Object.freeze(sortedDays),
    entries: Object.freeze(sortedEntries),
    ...(warnings.length > 0 ? { warnings: Object.freeze([...new Set(warnings)]) } : {})
  });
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
      mapperVersion: 'ical-window-map/2'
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
                  entries: parsed.entries,
                  ...(parsed.warnings && parsed.warnings.length > 0 ? { warnings: parsed.warnings } : {})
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
        const diagnostics: MappingDiagnostic[] = [];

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
          if (Array.isArray(rec.warnings)) {
            for (const warn of rec.warnings) {
              if (typeof warn === 'string' && warn.length > 0) {
                diagnostics.push(Object.freeze({
                  code: 'icalendar-recurrence-warning',
                  message: warn,
                  groupKey: 'calendar-window'
                }));
              }
            }
          }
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
        return Object.freeze({
          calendars: Object.freeze(calendars),
          ...(diagnostics.length > 0 ? { diagnostics: Object.freeze(diagnostics) } : {})
        });
      }
    })
  });
}
