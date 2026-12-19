import type { NextGenCalendarEntry, NextGenCalendarObservation, NextGenCalendarReading, NextGenCalendarSubscription } from '@worknerve/contracts/nextgen';
import { resolveReadUnitKey } from './read-unit-key.ts';
import { isValidNextGenTimeZone, parseCalendarDays, parseNextGenDate, parseNextGenInstant } from './nextgen.ts';

const bounded = (s: string) => typeof s === 'string' && s.trim().length > 0 && s.length <= 160;

/** Freeze the approved read target before calling the adapter. Changing an
 * account or date window must never inherit another subscription's cursor. */
export function pinCalendar(source: NextGenCalendarSubscription) {
  const unit = resolveReadUnitKey(source.unit);
  const businessTimeZone = isValidNextGenTimeZone(source.businessTimeZone);
  const from = parseNextGenDate(source.from), through = parseNextGenDate(source.through);
  const { subject, accountBinding, label } = source;
  if (unit.status !== 'ok' || !bounded(subject) || !bounded(accountBinding) || !bounded(label)
    || !businessTimeZone || !from || !through || from > through) return undefined;
  const days = (Date.parse(through) - Date.parse(from)) / 86400000 + 1;
  if (days > 3 * 366) return undefined;
  const contentVersion = source.versioning === 'content';
  const key = JSON.stringify([unit.key, accountBinding, businessTimeZone, from, through, source.resourceKey, contentVersion]);
  return Object.freeze({ subject, accountBinding, label, key, contentVersion, unit: unit.key, businessTimeZone, from, through, days });
}

export type PinnedCalendar = NonNullable<ReturnType<typeof pinCalendar>>;

/** Validate a full set of exceptions. A missing page, a different time zone
 * or a narrower interval cannot be interpreted as cancellation of a holiday. */
export function mapCalendar(target: PinnedCalendar, input: unknown): NextGenCalendarReading | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const raw = input as NextGenCalendarObservation;
  const unit = resolveReadUnitKey(raw.unit);
  if (raw.schema !== 'worknerve.nextgen.calendar.v1' || unit.status !== 'ok' || unit.key !== target.unit
    || raw.accountBinding !== target.accountBinding || raw.coverage !== 'complete' || raw.mode !== 'replace-window'
    || isValidNextGenTimeZone(raw.businessTimeZone) !== target.businessTimeZone
    || raw.from !== target.from || raw.through !== target.through
    || !Number.isSafeInteger(raw.revision) || raw.revision < 1
    || !Array.isArray(raw.days) || raw.days.length > target.days) return undefined;
  const observedAt = parseNextGenInstant(raw.observedAt);
  const days = parseCalendarDays(raw.days);
  if (!observedAt || !days || days.some(d => d.date < target.from || d.date > target.through || !bounded(d.label))) return undefined;
  const entries: NextGenCalendarEntry[] = [];
  if (raw.entries !== undefined) {
    if (!Array.isArray(raw.entries) || raw.entries.length > 4096) return undefined;
    for (const entry of raw.entries) {
      const date = parseNextGenDate(entry?.date);
      if (!date || date < target.from || date > target.through || !bounded(entry.label)) return undefined;
      if (entry.time !== undefined && (typeof entry.time !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(entry.time))) return undefined;
      entries.push(Object.freeze({ date, label: entry.label, ...(entry.time ? { time: entry.time } : {}) }));
    }
    entries.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.label.localeCompare(b.label));
  }
  return Object.freeze({
    revision: raw.revision, observedAt, businessTimeZone: target.businessTimeZone,
    from: target.from, through: target.through, days, ...(entries.length ? { entries: Object.freeze(entries) } : {})
  });
}
