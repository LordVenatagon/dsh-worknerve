import assert from 'node:assert/strict';
import test from 'node:test';
import { collectRows, traceDesign } from '../project-trace.mjs';

test('J06 scope finds both design tables, including the return trip and empty dependency', () => {
  const { commit, rows, gaps } = traceDesign('HEAD', ['XCON']);
  assert.match(commit, /^[a-f0-9]{40}$/);
  assert.deepEqual(gaps, []);
  assert.equal(Object.keys(rows).length, 30);
  const [scenario, handoff] = rows['XCON-04'];
  assert.match(scenario.text, /18→20→18/);
  assert.match(handoff.text, /原空查询失效/);
  assert.deepEqual(traceDesign(commit, ['XCON-04']).rows, { 'XCON-04': [scenario, handoff] });
});

test('a reference or a repeated row cannot substitute for the missing interface', () => {
  const location = 'a'.repeat(40) + ':docs/architecture/software/STRUCTURE.md:13:';
  const scenario = location + '| XCON-04 | input | expected |';
  const mention = location + '| XCON-03 | input | see XCON-04 |';
  const incomplete = location + '| XCON-04 | owner | contract |  | original |';
  const data = [scenario, mention, incomplete].join('\r\n');
  const { rows, gaps } = collectRows(data, ['XCON-04']);
  assert.deepEqual(Object.keys(rows), ['XCON-04']);
  assert.deepEqual(gaps, ['XCON-04 接口行缺失或重复']);
  assert.equal(collectRows(data + '\n' + scenario, ['XCON-04']).gaps.length, 2);
  assert.ok(collectRows(data, ['XCON']).gaps.includes('XCON-30 场景行缺失或重复'));
});

test('owner tables, numbered headings and historic acceptance cases are independently locatable', () => {
  const ids = ['BC-A05', 'PE-A06', 'IE-A02', 'SKL-001', 'SDK-01', 'P05-03', 'P06-03'];
  const { rows, gaps } = traceDesign('HEAD', [...ids, 'ABSENT-00']);
  assert.deepEqual(Object.keys(rows).sort(), ids.sort());
  assert.deepEqual(gaps, ['ABSENT-00 未找到原文']);
  assert.match(rows['P05-03'][0].text, /不隐式 seen/);
  assert.match(rows['SKL-001'][0].text, /^#### /);
});

test('invalid requests fail before reading the repository', () => {
  for (const [revision, ids] of [['main', ['XCON']], ['HEAD', []], ['HEAD', ['*']]]) {
    assert.throws(() => traceDesign(revision, ids), /Usage/);
  }
});
