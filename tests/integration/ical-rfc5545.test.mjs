import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseIcsWithIcalJs } from '../../packages/dsh-plugin/src/backend/icalendar.ts';
import { createAdapterFoundation } from '../../packages/worknerve/src/composition/adapter-foundation.ts';
import {
  createICalendarPlugin,
  parseStrictIcsWindow
} from '../../packages/worknerve/src/domains/adapter/plugins/icalendar.ts';

const ics = (...lines) => ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WorkNerve//RFC5545Test//ZH', ...lines, 'END:VCALENDAR'].join('\r\n');
const vevent = (...lines) => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'].join('\r\n');

async function syncCalendarWithPlugin(plugin, feedText, query) {
  const foundation = createAdapterFoundation({
    plugins: [plugin],
    transport: async req => {
      assert.equal(req.operationKey, 'calendar.feed.read');
      return { ok: true, value: { text: feedText, revision: 3 } };
    }
  });
  const binding = foundation.bindTopologyInstance({
    instanceId: 'inst-cal-test',
    sourceInstanceId: 'acme-cal-test',
    pluginId: 'public.ical',
    pluginVersion: '1.0.0',
    label: 'Test Calendar',
    authMode: 'public',
    allowedHosts: ['cal.internal.example'],
    allowedOperations: ['calendar.feed.read'],
    scopeConfig: {}
  }, 'calendar.read').value;
  const grant = foundation.broker.grant('zhou');
  const ac = new AbortController();
  return foundation.syncInstancePage({
    subject: 'zhou',
    ...grant,
    binding,
    request: {
      capabilityKey: 'calendar.read',
      mode: 'replace-window',
      query
    },
    runId: 'run-ical-rfc5545',
    scopeKey: 'cal-test',
    signal: ac.signal
  });
}

test('parseIcsWithIcalJs via createICalendarPlugin({ parseFeed }): DTEND expansion, CANCELLED, CLASS:PRIVATE, CATEGORIES, UTC Z & TZID -> Asia/Shanghai', async () => {
  let parseFeedCalls = 0;
  const plugin = createICalendarPlugin({
    parseFeed(text, opts) {
      parseFeedCalls += 1;
      return parseIcsWithIcalJs(text, opts);
    }
  });

  const enterpriseFeed = ics(
    'BEGIN:VTIMEZONE',
    'TZID:Custom/PlusTwo',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0200',
    'TZOFFSETTO:+0200',
    'END:STANDARD',
    'END:VTIMEZONE',
    // 3-day holiday with exclusive DTEND: Jan 1, 2, 3
    vevent(
      'UID:holiday-ny',
      'DTSTART;VALUE=DATE:20270101',
      'DTEND;VALUE=DATE:20270104',
      'SUMMARY:元旦三连休',
      'CATEGORIES:HOLIDAY'
    ),
    // Event starting before window is clipped to [from, through]
    vevent(
      'UID:freeze-clip',
      'DTSTART;VALUE=DATE:20261129',
      'DTEND;VALUE=DATE:20261202',
      'SUMMARY:跨月封网期',
      'CATEGORIES:FREEZE'
    ),
    // Workday & release-window classification
    vevent(
      'UID:workday-1',
      'DTSTART;VALUE=DATE:20270104',
      'SUMMARY:元旦补班',
      'CATEGORIES:WORKDAY'
    ),
    vevent(
      'UID:release-win',
      'DTSTART;VALUE=DATE:20270108',
      'SUMMARY:一月发版窗口',
      'CATEGORIES:RELEASE-WINDOW'
    ),
    // Cancelled event must be skipped (even without DTSTART)
    vevent(
      'UID:cancelled-holiday',
      'STATUS:CANCELLED',
      'SUMMARY:已取消假期'
    ),
    vevent(
      'UID:cancelled-dated',
      'DTSTART;VALUE=DATE:20270110',
      'STATUS:CANCELLED',
      'SUMMARY:已取消封网',
      'CATEGORIES:FREEZE'
    ),
    // Private & confidential events must be filtered on enterprise calendars
    vevent(
      'UID:private-enterprise',
      'DTSTART;VALUE=DATE:20270111',
      'CLASS:PRIVATE',
      'SUMMARY:高管私密行程',
      'CATEGORIES:FREEZE'
    ),
    vevent(
      'UID:confidential-enterprise',
      'DTSTART;VALUE=DATE:20270112',
      'CLASS:CONFIDENTIAL',
      'SUMMARY:机密审计',
      'CATEGORIES:FREEZE'
    ),
    // UTC Z -> Asia/Shanghai (+08:00): 2026-12-16T17:30:00Z -> 2026-12-17 01:30
    vevent(
      'UID:utc-review',
      'DTSTART:20261216T173000Z',
      'DTEND:20261216T183000Z',
      'SUMMARY:跨时区\\,发版评审',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-PT15M',
      'SUMMARY:ignored-alarm-summary',
      'END:VALARM'
    ),
    // Cross-timezone IANA TZID=America/New_York (EST = UTC-5) -> Asia/Shanghai (UTC+8):
    // 2027-01-15T10:00:00 EST == 15:00Z == 2027-01-15 23:00 Asia/Shanghai
    // Exclusive DTEND 11:00 EST == 16:00Z == 2027-01-16 00:00 Asia/Shanghai (must NOT spill into Jan 16)
    vevent(
      'UID:ny-sync',
      'DTSTART;TZID=America/New_York:20270115T100000',
      'DTEND;TZID=America/New_York:20270115T110000',
      'SUMMARY:纽约联调会'
    ),
    // Custom VTIMEZONE TZID (+02:00) -> Asia/Shanghai (+08:00): 10:00 -> 16:00
    vevent(
      'UID:custom-vtz',
      'DTSTART;TZID=Custom/PlusTwo:20270118T100000',
      'DTEND;TZID=Custom/PlusTwo:20270118T110000',
      'SUMMARY:自定义时区同步'
    )
  );

  const res = await syncCalendarWithPlugin(plugin, enterpriseFeed, {
    from: '2026-12-01',
    through: '2027-01-31',
    businessTimeZone: 'Asia/Shanghai',
    calendarRole: 'enterprise-freeze'
  });

  assert.equal(parseFeedCalls, 1);
  assert.equal(res.ok, true);
  const cal = res.value.mapped.calendars[0];
  assert.deepEqual(cal.days, [
    { date: '2026-12-01', kind: 'freeze', label: '跨月封网期' },
    { date: '2027-01-01', kind: 'holiday', label: '元旦三连休' },
    { date: '2027-01-02', kind: 'holiday', label: '元旦三连休' },
    { date: '2027-01-03', kind: 'holiday', label: '元旦三连休' },
    { date: '2027-01-04', kind: 'workday', label: '元旦补班' },
    { date: '2027-01-08', kind: 'release-window', label: '一月发版窗口' }
  ]);
  assert.deepEqual(cal.entries, [
    { date: '2026-12-17', time: '01:30', label: '跨时区,发版评审' },
    { date: '2027-01-15', time: '23:00', label: '纽约联调会' },
    { date: '2027-01-18', time: '16:00', label: '自定义时区同步' }
  ]);
  const serialized = JSON.stringify(cal);
  assert.doesNotMatch(serialized, /已取消|高管私密|机密审计|ignored-alarm/);
});

test('parseIcsWithIcalJs accepts valid feeds omitting UID and PRODID (e.g. intranet holiday mirrors)', () => {
  const minimalFeed = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20270101',
    'SUMMARY:元旦法定休假',
    'CATEGORIES:HOLIDAY',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20261231',
    'SUMMARY:年底封网禁发期',
    'CATEGORIES:FREEZE',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');
  const parsed = parseIcsWithIcalJs(minimalFeed, {
    from: '2026-12-01',
    through: '2027-01-31',
    businessTimeZone: 'Asia/Shanghai',
    role: 'enterprise-freeze'
  });
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.days, [
    { date: '2026-12-31', kind: 'freeze', label: '年底封网禁发期' },
    { date: '2027-01-01', kind: 'holiday', label: '元旦法定休假' }
  ]);
  assert.deepEqual(parsed.entries, []);
});

test('parseIcsWithIcalJs keeps CLASS:PRIVATE on personal-private calendars as entries (never overriding days)', () => {
  const personalFeed = ics(
    vevent(
      'UID:personal-leave',
      'DTSTART;VALUE=DATE:20270105',
      'DTEND;VALUE=DATE:20270107',
      'CLASS:PRIVATE',
      'SUMMARY:个人年假'
    ),
    vevent(
      'UID:personal-cancelled',
      'DTSTART;VALUE=DATE:20270108',
      'CLASS:PRIVATE',
      'STATUS:CANCELLED',
      'SUMMARY:已取消个人行程'
    )
  );
  const parsed = parseIcsWithIcalJs(personalFeed, {
    from: '2027-01-01',
    through: '2027-01-31',
    businessTimeZone: 'Asia/Shanghai',
    role: 'personal-private'
  });
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.days, []);
  assert.deepEqual(parsed.entries, [
    { date: '2027-01-05', label: '个人年假' },
    { date: '2027-01-06', label: '个人年假' }
  ]);
});

test('parseIcsWithIcalJs supports bounded RRULE + DURATION + EXDATE + RDATE expansion within query window', async () => {
  const plugin = createICalendarPlugin({ parseFeed: parseIcsWithIcalJs });
  const recurringFeed = ics(
    vevent(
      'UID:weekly-freeze',
      'DTSTART;VALUE=DATE:20270105',
      'DURATION:P2D',
      'RRULE:FREQ=WEEKLY;COUNT=3',
      'EXDATE;VALUE=DATE:20270112',
      'SUMMARY:周度封网演练',
      'CATEGORIES:FREEZE'
    ),
    vevent(
      'UID:daily-standup',
      'DTSTART:20270106T013000Z',
      'DURATION:PT1H',
      'RRULE:FREQ=DAILY;COUNT=2',
      'SUMMARY:发版晨会'
    )
  );

  const direct = parseIcsWithIcalJs(recurringFeed, {
    from: '2027-01-01',
    through: '2027-01-31',
    businessTimeZone: 'Asia/Shanghai',
    role: 'enterprise-freeze'
  });
  assert.equal(direct.ok, true);
  assert.deepEqual(direct.days, [
    { date: '2027-01-05', kind: 'freeze', label: '周度封网演练' },
    { date: '2027-01-06', kind: 'freeze', label: '周度封网演练' },
    // 2027-01-12/13 skipped by EXDATE
    { date: '2027-01-19', kind: 'freeze', label: '周度封网演练' },
    { date: '2027-01-20', kind: 'freeze', label: '周度封网演练' }
  ]);
  assert.deepEqual(direct.entries, [
    { date: '2027-01-06', time: '09:30', label: '发版晨会' },
    { date: '2027-01-07', time: '09:30', label: '发版晨会' }
  ]);

  const viaPlugin = await syncCalendarWithPlugin(plugin, recurringFeed, {
    from: '2027-01-01',
    through: '2027-01-31',
    businessTimeZone: 'Asia/Shanghai',
    calendarRole: 'enterprise-freeze'
  });
  assert.equal(viaPlugin.ok, true);
  assert.deepEqual(viaPlugin.value.mapped.calendars[0].days, direct.days);
  assert.deepEqual(viaPlugin.value.mapped.calendars[0].entries, direct.entries);
});

test('parseIcsWithIcalJs fails closed on invalid dates, truncated feeds, unknown TZID, conflicting categories, conflicting DTEND+DURATION, and negative duration', async () => {
  const plugin = createICalendarPlugin({ parseFeed: parseIcsWithIcalJs });
  const baseQuery = {
    from: '2026-01-01',
    through: '2027-12-31',
    businessTimeZone: 'Asia/Shanghai',
    calendarRole: 'enterprise-freeze'
  };

  const invalidFeeds = [
    // Impossible calendar dates
    ics(vevent('DTSTART;VALUE=DATE:20260230', 'SUMMARY:不存在的日期')),
    ics(vevent('DTSTART;VALUE=DATE:20269999', 'SUMMARY:非法月份日期')),
    ics(vevent('DTSTART;VALUE=DATE:20260229', 'SUMMARY:非闰年2月29')),
    // Truncated / unbalanced VCALENDAR
    'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART;VALUE=DATE:20270101\r\nSUMMARY:截断\r\n',
    // DTEND <= DTSTART
    ics(vevent('DTSTART;VALUE=DATE:20270104', 'DTEND;VALUE=DATE:20270104', 'SUMMARY:零长度')),
    ics(vevent('DTSTART;VALUE=DATE:20270105', 'DTEND;VALUE=DATE:20270104', 'SUMMARY:倒挂')),
    // Unknown TZID
    ics(vevent('DTSTART;TZID=Unknown/Elsewhere:20270105T100000', 'SUMMARY:未知时区')),
    // Conflicting explicit categories
    ics(vevent('DTSTART;VALUE=DATE:20270105', 'SUMMARY:冲突标签', 'CATEGORIES:FREEZE,WORKDAY')),
    // Conflicting DTEND + DURATION
    ics(vevent('UID:conflict-dur', 'DTSTART;VALUE=DATE:20270105', 'DTEND;VALUE=DATE:20270107', 'DURATION:P2D', 'SUMMARY:冲突时长')),
    // Negative DURATION
    ics(vevent('UID:neg-dur', 'DTSTART;VALUE=DATE:20270105', 'DURATION:-P1D', 'SUMMARY:负时长')),
    // Sub-day DURATION on VALUE=DATE event
    ics(vevent('UID:mismatch-dur', 'DTSTART;VALUE=DATE:20270105', 'DURATION:PT2H', 'SUMMARY:全天事件小时时长'))
  ];

  for (const bad of invalidFeeds) {
    const direct = parseIcsWithIcalJs(bad, {
      from: '2026-01-01',
      through: '2027-12-31',
      businessTimeZone: 'Asia/Shanghai',
      role: 'enterprise-freeze'
    });
    assert.equal(direct.ok, false, `Expected parseIcsWithIcalJs to reject: ${bad}`);

    const viaPlugin = await syncCalendarWithPlugin(plugin, bad, baseQuery);
    assert.equal(viaPlugin.ok, false);
    assert.equal(viaPlugin.error.code, 'inconsistent-page');
  }
});

test('hardened pure-TS fallback parseStrictIcsWindow: multi-day DTEND, CANCELLED, CLASS:PRIVATE, bounded RRULE+DURATION, and fail-closed validation', async () => {
  // 1) Multi-day exclusive DTEND (both shorthand DTSTART:20270101 and explicit VALUE=DATE),
  //    STATUS:CANCELLED skipped, CLASS:PRIVATE & CLASS:CONFIDENTIAL skipped on enterprise,
  //    VTIMEZONE with RRULE inside STANDARD allowed, VALARM ignored.
  const validFeed = ics(
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Shanghai',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'RRULE:FREQ=YEARLY;BYMONTH=1;BYMONTHDAY=1',
    'END:STANDARD',
    'END:VTIMEZONE',
    vevent(
      'DTSTART:20270101',
      'DTEND:20270104',
      'SUMMARY:元旦三天假期',
      'CATEGORIES:HOLIDAY'
    ),
    vevent(
      'DTSTART;VALUE=DATE:20270105',
      'DTEND;VALUE=DATE:20270107',
      'SUMMARY:企业封网窗口',
      'CATEGORIES:FREEZE',
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:-PT10M',
      'SUMMARY:alarm-must-not-override',
      'END:VALARM'
    ),
    vevent(
      'DTSTART:20270108',
      'STATUS:CANCELLED',
      'SUMMARY:已取消活动'
    ),
    vevent(
      'DTSTART:20270109',
      'CLASS:PRIVATE',
      'SUMMARY:私密日程'
    ),
    vevent(
      'DTSTART:20270110',
      'CLASS:CONFIDENTIAL',
      'SUMMARY:机密日程'
    ),
    // Leap day 2028-02-29 is valid when in window
    vevent(
      'DTSTART;VALUE=DATE:20280229',
      'SUMMARY:闰年调休日',
      'CATEGORIES:WORKDAY'
    )
  );

  const parsed = parseStrictIcsWindow(validFeed, {
    from: '2027-01-01',
    through: '2028-03-01',
    role: 'enterprise-freeze'
  });
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.days, [
    { date: '2027-01-01', kind: 'holiday', label: '元旦三天假期' },
    { date: '2027-01-02', kind: 'holiday', label: '元旦三天假期' },
    { date: '2027-01-03', kind: 'holiday', label: '元旦三天假期' },
    { date: '2027-01-05', kind: 'freeze', label: '企业封网窗口' },
    { date: '2027-01-06', kind: 'freeze', label: '企业封网窗口' },
    { date: '2028-02-29', kind: 'workday', label: '闰年调休日' }
  ]);
  assert.deepEqual(parsed.entries, []);

  // CLASS:PRIVATE preserved on personal-private role
  const personalParsed = parseStrictIcsWindow(
    ics(vevent('DTSTART;VALUE=DATE:20270109', 'CLASS:PRIVATE', 'SUMMARY:个人休假')),
    { from: '2027-01-01', through: '2027-01-31', role: 'personal-private' }
  );
  assert.equal(personalParsed.ok, true);
  assert.deepEqual(personalParsed.days, []);
  assert.deepEqual(personalParsed.entries, [{ date: '2027-01-09', label: '个人休假' }]);

  // 2) Invalid calendar dates rejected (20269999, 20260230, 20260229)
  for (const badDate of ['20269999', '20260230', '20260229']) {
    const res = parseStrictIcsWindow(
      ics(vevent(`DTSTART;VALUE=DATE:${badDate}`, 'SUMMARY:非法日期')),
      { from: '2026-01-01', through: '2027-12-31', role: 'public-statutory' }
    );
    assert.equal(res.ok, false, `Expected fallback to reject invalid date ${badDate}`);
    assert.equal(res.reason, 'invalid-date-format');
  }

  // 3) Truncated feed rejected fail-closed
  const truncated = parseStrictIcsWindow(
    'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nDTSTART:20270101\r\nSUMMARY:截断\r\n',
    { from: '2027-01-01', through: '2027-01-31', role: 'public-statutory' }
  );
  assert.equal(truncated.ok, false);
  assert.equal(truncated.reason, 'unbalanced-vcalendar');

  // 4) Bounded RRULE + DURATION + EXDATE + RDATE expansion succeeds cleanly in pure-TS fallback & default plugin
  const recFeed = ics(
    vevent(
      'DTSTART;VALUE=DATE:20270101',
      'DURATION:P2D',
      'RRULE:FREQ=WEEKLY;COUNT=4',
      'EXDATE;VALUE=DATE:20270108',
      'RDATE;VALUE=DATE:20270129',
      'SUMMARY:周期封网',
      'CATEGORIES:FREEZE'
    )
  );
  const recParsed = parseStrictIcsWindow(recFeed, {
    from: '2027-01-01',
    through: '2027-01-31',
    role: 'enterprise-freeze'
  });
  assert.equal(recParsed.ok, true);
  assert.deepEqual(recParsed.days, [
    { date: '2027-01-01', kind: 'freeze', label: '周期封网' },
    { date: '2027-01-02', kind: 'freeze', label: '周期封网' },
    // 2027-01-08/09 excluded via EXDATE
    { date: '2027-01-15', kind: 'freeze', label: '周期封网' },
    { date: '2027-01-16', kind: 'freeze', label: '周期封网' },
    { date: '2027-01-22', kind: 'freeze', label: '周期封网' },
    { date: '2027-01-23', kind: 'freeze', label: '周期封网' },
    // 2027-01-29/30 added via RDATE with DURATION:P2D
    { date: '2027-01-29', kind: 'freeze', label: '周期封网' },
    { date: '2027-01-30', kind: 'freeze', label: '周期封网' }
  ]);

  const viaDefaultPlugin = await syncCalendarWithPlugin(createICalendarPlugin(), recFeed, {
    from: '2027-01-01',
    through: '2027-01-31',
    businessTimeZone: 'Asia/Shanghai',
    calendarRole: 'enterprise-freeze'
  });
  assert.equal(viaDefaultPlugin.ok, true);
  assert.deepEqual(viaDefaultPlugin.value.mapped.calendars[0].days, recParsed.days);

  // 5) Conflicting DTEND+DURATION, negative DURATION, and malformed TZID still fail closed in fallback
  const conflictDur = parseStrictIcsWindow(
    ics(vevent('DTSTART;VALUE=DATE:20270101', 'DTEND;VALUE=DATE:20270103', 'DURATION:P2D', 'SUMMARY:冲突时长')),
    { from: '2027-01-01', through: '2027-01-31', role: 'enterprise-freeze' }
  );
  assert.equal(conflictDur.ok, false);
  assert.equal(conflictDur.reason, 'conflicting-dtend-and-duration');

  const negDur = parseStrictIcsWindow(
    ics(vevent('DTSTART;VALUE=DATE:20270101', 'DURATION:-P1D', 'SUMMARY:负时长')),
    { from: '2027-01-01', through: '2027-01-31', role: 'enterprise-freeze' }
  );
  assert.equal(negDur.ok, false);
  assert.equal(negDur.reason, 'invalid-dtend-range');

  const badTz = parseStrictIcsWindow(
    ics(vevent('DTSTART;TZID=Invalid/Nowhere:20270105T100000', 'SUMMARY:非法时区')),
    { from: '2027-01-01', through: '2027-01-31', businessTimeZone: 'Asia/Shanghai', role: 'enterprise-freeze' }
  );
  assert.equal(badTz.ok, false);
  assert.equal(badTz.reason, 'invalid-tzid');
});
