import type {
  CalendarDayFacet,
  CalendarReleaseStatus,
  CalendarWorkStatus,
  CivilDate,
  ScheduleRevisionPayload,
  ScheduleState
} from '@worknerve/contracts/kernel';

const CIVIL_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

const SPECIFIC_WORK_STATUSES: ReadonlySet<CalendarWorkStatus> = new Set([
  'statutory-holiday',
  'makeup-workday'
]);

const RELEASE_PRIORITY: Readonly<Record<CalendarReleaseStatus, number>> = {
  open: 0,
  'release-window': 1,
  freeze: 2
};

function getDateFormatter(businessTimeZone: string): Intl.DateTimeFormat {
  let formatter = FORMATTER_CACHE.get(businessTimeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: businessTimeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    FORMATTER_CACHE.set(businessTimeZone, formatter);
  }
  return formatter;
}

function parseCivilDateParts(value: string): readonly [number, number, number] | null {
  const match = CIVIL_DATE_RE.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return [year, month, day];
}

function formatCivilDate(year: number, month: number, day: number): CivilDate {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}` as CivilDate;
}

/** Validates a strict business civil date (`YYYY-MM-DD`) against the Gregorian calendar. */
export function isValidCivilDate(value: unknown): value is CivilDate {
  return typeof value === 'string' && parseCivilDateParts(value) !== null;
}

/**
 * Converts an epoch instant (`ms`) into a `CivilDate` in `businessTimeZone`
 * via `Intl.DateTimeFormat('en-CA', ...)` — never slices UTC strings.
 */
export function instantMsToCivilDate(
  ms: number,
  businessTimeZone = 'Asia/Shanghai'
): CivilDate {
  if (!Number.isFinite(ms)) {
    throw new RangeError(`instantMsToCivilDate requires a finite timestamp, got ${String(ms)}`);
  }
  const formatter = getDateFormatter(businessTimeZone);
  const parts = formatter.formatToParts(new Date(ms));
  let year = '';
  let month = '';
  let day = '';
  for (const part of parts) {
    if (part.type === 'year') year = part.value;
    else if (part.type === 'month') month = part.value;
    else if (part.type === 'day') day = part.value;
  }
  const candidate = `${year.padStart(4, '0')}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  if (!isValidCivilDate(candidate)) {
    throw new RangeError(`Failed to project instant ${String(ms)} in timeZone ${businessTimeZone}`);
  }
  return candidate;
}

/** Chronologically compares two valid `CivilDate` values. */
export function compareCivilDate(a: CivilDate, b: CivilDate): -1 | 0 | 1 {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** Adds an integer number of civil calendar days to a `CivilDate` without DST drift. */
export function addCivilDays(date: CivilDate, delta: number): CivilDate {
  const parts = parseCivilDateParts(date);
  if (!parts) {
    throw new RangeError(`Invalid CivilDate: ${String(date)}`);
  }
  if (!Number.isFinite(delta)) {
    throw new RangeError(`Invalid civil day delta: ${String(delta)}`);
  }
  const shifted = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + Math.trunc(delta)));
  return formatCivilDate(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth() + 1,
    shifted.getUTCDate()
  );
}

/** Computes whole civil days from `from` to `to` (`to - from`). */
export function diffCivilDays(from: CivilDate, to: CivilDate): number {
  const a = parseCivilDateParts(from);
  const b = parseCivilDateParts(to);
  if (!a || !b) {
    throw new RangeError(`Invalid CivilDate pair: ${String(from)} -> ${String(to)}`);
  }
  const msA = Date.UTC(a[0], a[1] - 1, a[2]);
  const msB = Date.UTC(b[0], b[1] - 1, b[2]);
  return Math.round((msB - msA) / 86_400_000);
}

function mergeLabels(prevLabel?: string, nextLabel?: string): string | undefined {
  const parts: string[] = [];
  for (const raw of [prevLabel, nextLabel]) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    for (const token of trimmed.split(' · ')) {
      const clean = token.trim();
      if (clean && !parts.includes(clean)) parts.push(clean);
    }
  }
  return parts.length > 0 ? parts.join(' · ') : undefined;
}

/**
 * Merges two `CalendarDayFacet` records for the same civil date while preserving
 * orthogonal `workStatus` × `releaseStatus` dimensions (e.g. Sunday `makeup-workday` + `freeze`).
 */
export function mergeCalendarDayFacet(
  prev: CalendarDayFacet | undefined,
  next: CalendarDayFacet
): CalendarDayFacet {
  if (!prev) {
    return next.label?.trim()
      ? {
          civilDate: next.civilDate,
          workStatus: next.workStatus,
          releaseStatus: next.releaseStatus,
          label: next.label.trim()
        }
      : {
          civilDate: next.civilDate,
          workStatus: next.workStatus,
          releaseStatus: next.releaseStatus
        };
  }

  const workStatus: CalendarWorkStatus =
    SPECIFIC_WORK_STATUSES.has(prev.workStatus) && !SPECIFIC_WORK_STATUSES.has(next.workStatus)
      ? prev.workStatus
      : next.workStatus;

  const releaseStatus: CalendarReleaseStatus =
    RELEASE_PRIORITY[prev.releaseStatus] > RELEASE_PRIORITY[next.releaseStatus]
      ? prev.releaseStatus
      : next.releaseStatus;

  const label = mergeLabels(prev.label, next.label);
  return label
    ? { civilDate: next.civilDate, workStatus, releaseStatus, label }
    : { civilDate: next.civilDate, workStatus, releaseStatus };
}

export type CalendarLookup =
  | ReadonlyMap<CivilDate, CalendarDayFacet>
  | Readonly<Record<string, CalendarDayFacet | undefined>>;

/** Returns true iff `plannedDate` is non-null and falls on a `releaseStatus === 'freeze'` day. */
export function hasFreezeClash(
  plannedDate: CivilDate | null | undefined,
  calendarMap: CalendarLookup
): boolean {
  if (!plannedDate || !isValidCivilDate(plannedDate)) return false;
  const facet =
    calendarMap instanceof Map
      ? calendarMap.get(plannedDate)
      : (calendarMap as Readonly<Record<string, CalendarDayFacet | undefined>>)[plannedDate];
  return facet?.releaseStatus === 'freeze';
}

export type ResolvedSchedule = Readonly<{
  scheduleState: ScheduleState;
  startDate: CivilDate | null;
  originalPlanDate: CivilDate | null;
  currentPlanDate: CivilDate | null;
}>;

/**
 * Resolves entity schedule dates without ever fabricating dates.
 * `tbd` and `unbounded` ALWAYS keep `originalPlanDate: null, currentPlanDate: null`.
 */
export function resolveEntitySchedule(input: {
  scheduleState?: ScheduleState;
  startDate?: CivilDate | null;
  plannedDate?: CivilDate | null;
  revisions?: readonly ScheduleRevisionPayload[];
}): ResolvedSchedule {
  const startDate = input.startDate && isValidCivilDate(input.startDate) ? input.startDate : null;
  const explicitPlan =
    input.plannedDate && isValidCivilDate(input.plannedDate) ? input.plannedDate : null;
  const revisions = input.revisions ?? [];

  if (input.scheduleState === 'tbd' || input.scheduleState === 'unbounded') {
    return {
      scheduleState: input.scheduleState,
      startDate,
      originalPlanDate: null,
      currentPlanDate: null
    };
  }

  let originalPlanDate: CivilDate | null = null;
  let currentPlanDate: CivilDate | null = explicitPlan;

  if (revisions.length > 0) {
    for (const rev of revisions) {
      if (rev.fromDate && isValidCivilDate(rev.fromDate)) {
        originalPlanDate = rev.fromDate;
        break;
      }
      if (rev.toDate && isValidCivilDate(rev.toDate)) {
        originalPlanDate = rev.toDate;
        break;
      }
    }
    const latest = revisions[revisions.length - 1];
    if (latest) {
      currentPlanDate =
        latest.toDate && isValidCivilDate(latest.toDate) ? latest.toDate : null;
    }
  }

  if (originalPlanDate === null) {
    originalPlanDate = explicitPlan ?? currentPlanDate;
  }

  if (input.scheduleState === 'scheduled') {
    return {
      scheduleState: 'scheduled',
      startDate,
      originalPlanDate,
      currentPlanDate
    };
  }

  if (currentPlanDate !== null || originalPlanDate !== null) {
    return {
      scheduleState: 'scheduled',
      startDate,
      originalPlanDate,
      currentPlanDate
    };
  }

  return {
    scheduleState: 'tbd',
    startDate,
    originalPlanDate: null,
    currentPlanDate: null
  };
}

/** Checks whether an active (non-completed) planned civil date is strictly before `todayCivilDate`. */
export function isPlanOverdue(
  currentPlanDate: CivilDate | null,
  todayCivilDate: CivilDate,
  completed: boolean
): boolean {
  if (completed || !currentPlanDate || !isValidCivilDate(currentPlanDate)) return false;
  return compareCivilDate(currentPlanDate, todayCivilDate) < 0;
}
