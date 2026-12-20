import { subscribeICalendar } from './icalendar.ts';

const unit = Object.freeze({
  packageId: 'worknerve.demo', packageVersion: '1', instanceId: 'demo-calendar',
  sourceInstanceId: 'demo-organization', stream: 'work-calendar', capability: 'calendar.read',
  scope: 'project-calendar', cursorContractVersion: '1'
});
const binding = {
  unit, accountBinding: 'demo-account', businessTimeZone: 'Asia/Singapore',
  from: '2026-11-01', through: '2027-01-31'
} as const;

function demoFile(changed: boolean, observedAt: string) {
  const stamp = 'DTSTAMP:' + observedAt.replace(/[-:]/g, '');
  const exception = (date: string, category: string, label: string) => [
    'BEGIN:VEVENT', 'UID:day-' + date, stamp,
    'DTSTART;VALUE=DATE:' + date, 'CATEGORIES:' + category, 'SUMMARY:' + label, 'END:VEVENT'
  ];
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WorkNerve//Demo//ZH',
    ...exception(changed ? '20261220' : '20261219', 'WORKDAY', '项目调休补班'),
    ...(changed ? exception('20261217', 'HOLIDAY', '项目调休') : []),
    ...exception('20261225', 'HOLIDAY', '年末假期'),
    ...exception('20270101', 'HOLIDAY', '新年假期'),
    'BEGIN:VEVENT', 'UID:team-review', stamp,
    'DTSTART:20261217T020000Z', 'DTEND:20261217T023000Z', 'SUMMARY:交付协调会', 'END:VEVENT',
    'END:VCALENDAR', ''
  ].join('\r\n');
}

/** The sandbox simulates an approved connector. A notification never
 * carries calendar content. A real connector owns its own upstream cursor. */
export async function createBuiltinCalendarSource(scenario: 'demo' | 'schedule' = 'demo', cedarNamespace?: string) {
  let changed = false;
  const feed = await subscribeICalendar({
    ...binding, subject: 'A', label: '项目工作日历',
    ...(cedarNamespace ? {
      subject: 'trial-zhou', accountBinding: 'cedar-zhou',
      unit: { ...unit, packageId: 'worknerve.synthetic.cedar', packageVersion: '2',
        instanceId: 'cedar-' + cedarNamespace, sourceInstanceId: 'cedar' }
    } : {}),
    url: 'webcal://calendar.example.invalid/project.ics',
    versioning: 'source', dayKinds: { HOLIDAY: 'holiday', WORKDAY: 'workday' },
    async read(url, { checkpoint }) {
      if (url !== 'https://calendar.example.invalid/project.ics') throw new Error('Unknown demo calendar');
      changed ||= checkpoint >= 2;
      const observedAt = scenario === 'schedule'
        ? (changed ? '2026-12-15T00:45:00Z' : '2026-12-15T00:30:00Z')
        : (changed ? '2026-12-16T07:45:00Z' : '2026-12-16T06:30:00Z');
      return { text: demoFile(changed, observedAt), revision: changed ? 2 : 1, observedAt };
    }
  });
  return {
    subscription: feed.subscription,
    async notify() { changed = true; await feed.refresh(); }
  };
}
