import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { projectSource } from './nextgen-project-source.mjs';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { deviceLanguage, chooseLanguage, msg, weekday, calendarMonth, dayCount } from '../../packages/dsh-plugin/src/client/workspace/i18n/locale.ts';
import { calendarMark, datedCaption } from '../../packages/dsh-plugin/src/client/workspace/domain/calendarReference.ts';
import { collectReadings } from '../../packages/dsh-plugin/src/client/workspace/domain/signals.ts';

test('workbench language is local to display, including a source value identical to a control', () => {
  assert.equal(deviceLanguage('zh-Hans-CN'), 'zh-CN');
  assert.equal(deviceLanguage('zh-TW'), 'zh-CN');
  assert.equal(deviceLanguage('en-GB'), 'en');
  assert.equal(deviceLanguage('fr-FR'), 'en');
  const raw = structuredClone(buildBuiltinNextGenRevision(1));
  const req = raw.requirements.find(r => r.id === 'R-104');
  req.title = '我的工作';
  req.phases[0].title = 'Today';
  const source = projectSource(raw);
  const before = structuredClone(source.snapshot);
  const days = [...source.rows].map(row => [row.r.id, row.late, row.delivery]);
  const records = view => collectReadings(view).all.map(item => item.key);
  const keys = records(source);
  try {
    chooseLanguage('en');
    const local = project(source.snapshot, undefined, 'America/Los_Angeles');
    assert.equal(local.language, 'en');
    assert.equal(msg('我的工作'), 'My work');
    assert.equal(local.places.get('requirement/R-104').title, '我的工作');
    assert.equal(local.req.get('R-104').phases[0].title, 'Today');
    assert.equal(local.search('我的工作')[0].id, 'R-104');
    assert.equal(local.today, source.today);
    assert.deepEqual(local.rows.map(row => [row.r.id, row.late, row.delivery]), days);
    assert.deepEqual(records(local), keys);
    assert.deepEqual(local.snapshot, before);
    assert.equal(weekday(4), 'Thu');
    assert.equal(calendarMonth('2026-12-17', true), 'Dec 2026');
    assert.equal(dayCount(1), '1 day');
    assert.equal(datedCaption('Due tomorrow', '2026-12-16', '2026-12-21'), 'Due 12/17');
    const calendar = new Map([['2026-10-01', { kind: 'workday', label: '我的工作' }]]);
    const holiday = calendarMark({calendar}, '2026-10-01');
    assert.match(holiday.label, /^我的工作 .+National Day/);
    assert.equal(holiday.kind, 'workday');
  } finally {
    chooseLanguage('auto');
  }
  assert.equal(msg('我的工作'), '我的工作');
  assert.equal(weekday(4), '周四');
});
