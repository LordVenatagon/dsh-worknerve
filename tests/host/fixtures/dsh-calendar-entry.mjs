// Trusted composition for one installed, isolated synthetic DSH Web trial.
// The fixture is copied beside the real Loader bundle inside its own profile.
import { watchFile, unwatchFile } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { subscribeICalendar, withCalendarSubscription } from './host.js';

const file = new URL('./team.ics', import.meta.url);
const feed = await subscribeICalendar({
  unit: { packageId: 'team', packageVersion: '1', instanceId: 'trial', sourceInstanceId: 'office',
    stream: 'project', capability: 'calendar.read', scope: 'office', cursorContractVersion: '1' },
  subject: 'A', accountBinding: 'trial-reader', label: '研发值班日历', businessTimeZone: 'Asia/Singapore',
  from: '2026-12-01', through: '2027-01-31', dayKinds: { REST: 'holiday' },
  url: 'webcal://team.example.invalid/work.ics?key=synthetic-private',
  read(url, { signal }) {
    if (url !== 'https://team.example.invalid/work.ics?key=synthetic-private') throw new Error('Unexpected calendar');
    return readFile(file, { encoding: 'utf8', signal });
  },
  watch(refresh) {
    watchFile(file, { persistent: false, interval: 100 }, refresh);
    return () => unwatchFile(file, refresh);
  }
});

export const { name, inject, apply } = withCalendarSubscription(feed.subscription);
