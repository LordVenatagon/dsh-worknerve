// Trusted composition for one installed, isolated synthetic DSH Web trial.
// The fixture is copied beside the real Loader bundle inside its own profile.
import { watchFile, unwatchFile } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { subscribeICalendar, withCalendarSubscription } from './host.js';

const file = new URL('./team.ics', import.meta.url);
// In the paired Cedar exercise lose the first watch, then lose one read.
// There is no second notification to rescue that read.
const recovery = !!process.env.WORKNERVE_DSH_NEXTGEN_R101_AUDIT;
let first = true, sent = false, disconnected = false;
const feed = await subscribeICalendar({
  unit: { packageId: 'team', packageVersion: '1', instanceId: 'trial', sourceInstanceId: 'office',
    stream: 'project', capability: 'calendar.read', scope: 'office', cursorContractVersion: '1' },
  subject: 'A', accountBinding: 'trial-reader', label: '研发值班日历', businessTimeZone: 'Asia/Singapore',
  from: '2026-12-01', through: '2027-01-31', dayKinds: { REST: 'holiday' },
  url: 'webcal://team.example.invalid/work.ics?key=synthetic-private',
  read(url, { signal }) {
    if (url !== 'https://team.example.invalid/work.ics?key=synthetic-private') throw new Error('Unexpected calendar');
    if (disconnected) { disconnected = false; throw Error('synthetic disconnect'); }
    return readFile(file, { encoding: 'utf8', signal });
  },
  watch(refresh) {
    if (recovery && first) { first = false; throw Error('synthetic watch failure'); }
    const notify = () => {
      if (recovery && sent) return;
      sent = disconnected = recovery;
      void refresh();
    };
    watchFile(file, { persistent: false, interval: 100 }, notify);
    return () => unwatchFile(file, notify);
  }
});

export const { name, inject, apply } = withCalendarSubscription(feed.subscription);
