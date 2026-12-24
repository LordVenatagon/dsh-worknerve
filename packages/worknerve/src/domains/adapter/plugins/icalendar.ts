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
const DATETIME_COMPACT_RE = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z?$/;
const VALID_ROLES = new Set<CalendarRole>([
  'public-statutory',
  'enterprise-workday',
  'enterprise-freeze',
  'enterprise-release',
  'personal-private'
]);

function asRecord(value: unknown): JsonRecord | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : undefined;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
}

function classifyDayKind(categories: string, summary: string, role: CalendarRole): CalendarDayKind {
  const upper = `${categories} ${summary}`.toUpperCase();
  if (upper.includes('FREEZE') || upper.includes('封网') || upper.includes('禁发')) return 'freeze';
  if (upper.includes('RELEASE') || upper.includes('发版窗口') || upper.includes('发布窗口')) return 'release-window';
  if (upper.includes('WORKDAY') || upper.includes('调休上班') || upper.includes('补班')) return 'workday';
  if (role === 'enterprise-freeze') return 'freeze';
  if (role === 'enterprise-release') return 'release-window';
  return 'holiday';
}

/**
 * Strict, fail-closed RFC 5545 VCALENDAR/VEVENT parser for full replace-window
 * calendar feeds (public statutory, enterprise freeze/workday, personal private).
 * Rejects truncated or unbalanced VCALENDAR blocks so a broken download can
 * never silently erase holidays or freeze windows.
 */
export function parseStrictIcsWindow(
  text: string,
  options: Readonly<{ from: string; through: string; role: CalendarRole }>
): Readonly<{
  ok: true;
  days: readonly Readonly<{ date: string; kind: CalendarDayKind; label: string }>[];
  entries: readonly Readonly<{ date: string; time?: string; label: string }>[];
}> | Readonly<{ ok: false; reason: string }> {
  if (typeof text !== 'string' || text.length === 0 || text.length > 1_000_000 || /\0/.test(text)) {
    return { ok: false, reason: 'invalid-ics-text' };
  }
  const lines = text.replace(/^\uFEFF/, '').replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter(l => l.length > 0);
  if (lines[0]?.toUpperCase() !== 'BEGIN:VCALENDAR' || lines.at(-1)?.toUpperCase() !== 'END:VCALENDAR') {
    return { ok: false, reason: 'unbalanced-vcalendar' };
  }

  const stack: string[] = [];
  let inEvent = false;
  let current: { dtstart?: string; isDateOnly?: boolean; summary?: string; categories?: string } | undefined;
  const days: { date: string; kind: CalendarDayKind; label: string }[] = [];
  const entries: { date: string; time?: string; label: string }[] = [];

  for (const line of lines) {
    const upper = line.toUpperCase();
    if (upper.startsWith('BEGIN:')) {
      const comp = upper.slice(6).trim();
      stack.push(comp);
      if (comp === 'VEVENT') {
        if (inEvent) return { ok: false, reason: 'nested-vevent' };
        inEvent = true;
        current = {};
      }
      continue;
    }
    if (upper.startsWith('END:')) {
      const comp = upper.slice(4).trim();
      if (stack.pop() !== comp) return { ok: false, reason: 'mismatched-end-component' };
      if (comp === 'VEVENT' && current) {
        if (!current.dtstart || !current.summary) return { ok: false, reason: 'incomplete-vevent' };
        if (current.isDateOnly) {
          const m = DATE_COMPACT_RE.exec(current.dtstart);
          if (!m) return { ok: false, reason: 'invalid-date-format' };
          const date = `${m[1]}-${m[2]}-${m[3]}`;
          if (date >= options.from && date <= options.through) {
            if (options.role === 'personal-private') {
              entries.push(Object.freeze({ date, label: current.summary }));
            } else {
              days.push(Object.freeze({
                date,
                kind: classifyDayKind(current.categories ?? '', current.summary, options.role),
                label: current.summary
              }));
            }
          }
        } else {
          const m = DATETIME_COMPACT_RE.exec(current.dtstart);
          if (!m) return { ok: false, reason: 'invalid-datetime-format' };
          const date = `${m[1]}-${m[2]}-${m[3]}`;
          const time = `${m[4]}:${m[5]}`;
          if (date >= options.from && date <= options.through) {
            entries.push(Object.freeze({ date, time, label: current.summary }));
          }
        }
        inEvent = false;
        current = undefined;
      }
      continue;
    }

    if (!inEvent || !current) continue;
    const colon = line.indexOf(':');
    if (colon <= 0) return { ok: false, reason: 'malformed-ics-property' };
    const propHeader = line.slice(0, colon).toUpperCase();
    const propValue = line.slice(colon + 1).trim();
    const propName = propHeader.split(';')[0];

    if (propName === 'DTSTART') {
      current.dtstart = propValue;
      current.isDateOnly = propHeader.includes('VALUE=DATE') && !propHeader.includes('VALUE=DATE-TIME') ||
        DATE_COMPACT_RE.test(propValue);
    } else if (propName === 'SUMMARY') {
      current.summary = propValue.replace(/\\,/g, ',').replace(/\\n/gi, ' ');
    } else if (propName === 'CATEGORIES') {
      current.categories = propValue;
    }
  }

  if (stack.length !== 0) return { ok: false, reason: 'unclosed-component' };
  days.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));
  entries.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? '') || a.label.localeCompare(b.label));
  return { ok: true, days: Object.freeze(days), entries: Object.freeze(entries) };
}

/**
 * Official public iCalendar plugin (ADR-0005 Step 2).
 * Serves three calendar roles identically through one contract:
 * - Auth-C public statutory holidays
 * - Auth-A/C enterprise freeze/workday/release-window calendars
 * - Auth-A personal private .ics subscriptions (local config only, never in shared artifact)
 */
export function createICalendarPlugin(): AdapterPlugin {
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
        const parsed = parseStrictIcsWindow(text, { from, through, role: calendarRole });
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
