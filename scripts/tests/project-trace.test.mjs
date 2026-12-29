import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { collectRows, traceDesign, traceReschedule } from '../project-trace.mjs';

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

test('all T02 index entries have a separate detailed source, never the index itself', () => {
  const matrix = 'docs/adapter/T02-ACCEPTANCE-MATRIX.md';
  const text = execFileSync('git', ['show', 'HEAD:' + matrix], { encoding: 'utf8', windowsHide: true });
  const index = text.slice(text.indexOf('## 2.'), text.indexOf('## 3.'));
  const ids = [...index.matchAll(/^\| ([A-Z][A-Z0-9-]*\d) \|/gm)].map(m => m[1]);
  assert.equal(new Set(ids).size, 106);
  const { rows, gaps } = traceDesign('HEAD', ids);
  assert.deepEqual(gaps, []);
  for (const id of ids) {
    assert.equal(rows[id].length, 1, id);
    const row = rows[id][0];
    if (row.path === matrix) assert.ok(row.line > text.slice(0, text.indexOf('## 3.')).split('\n').length);
  }
  const onlyIndex = 'f'.repeat(40) + ':' + matrix + ':78:| MAP-15 | see §3 |';
  assert.deepEqual(collectRows(onlyIndex, ['MAP-15']).gaps, ['MAP-15 未找到原文']);
});

test('the original release, public platform and P2 rows remain accessible', () => {
  const { rows, gaps } = traceDesign('HEAD', ['FR', 'EP', 'D', 'T', 'N', 'A', 'I', 'P', 'Q']);
  assert.deepEqual(gaps, []);
  for (const [family, count, path] of [
    [/^FR-\d+$/, 13, 'docs/FIRST-RELEASE-GATES.md'],
    [/^EP-\d+$/, 8, 'docs/PRODUCT-ROADMAP.md'],
    [/^[DTNAIPQ]-\d+$/, 37, 'docs/FIRST-RELEASE-GATES.md'],
  ]) {
    assert.equal(Object.entries(rows).filter(([id, locations]) =>
      family.test(id) && locations.some(row => row.path === path)).length, count);
  }
});

test('R-101 links business inputs, the actual DD-09 example and Atlas in the same revision', () => {
  const { commit, rows, gaps } = traceDesign('HEAD', ['R-101', 'XCON-04']);
  assert.deepEqual(gaps, []);
  assert.equal(rows['XCON-04'].length, 2);
  const scenario = rows['R-101'];
  assert.deepEqual(traceDesign(commit, ['R-101']).rows['R-101'], scenario);
  const vision = scenario.find(row => row.path === 'docs/PRODUCT-VISION.md');
  assert.match(vision.text, /多对多.*独立任务/);
  const body = scenario.find(row => row.path.endsWith('/WORKBENCH.md'));
  assert.match(body.text, /保持选中.*真实改期发生时间.*新计划日期/);
  assert.ok(scenario.some(row => row.path.endsWith('/STRUCTURE.md')));
  assert.ok(scenario.some(row => row.text.includes('首屏今日')));
  assert.ok(scenario.some(row => row.text.includes('关闭恢复焦点')));
  assert.ok(scenario.some(row => row.path.endsWith('.html')));
  assert.ok(scenario.some(row => row.path.endsWith('.png')));

  // The same text in a summary, a duplicated gate or an absent image is not evidence.
  const lines = scenario.filter(row => row.line).map(row =>
    commit + ':' + row.path + ':' + row.line + ':' + row.text);
  const copy = lines.find(line => line.includes('| T-04 |'));
  const broken = [...lines, copy].join('\n').replace(body.path, 'docs/PRODUCT-ROADMAP.md');
  const files = scenario.filter(row => row.path.endsWith('.html')).map(row => row.path);
  const missing = traceReschedule(broken, files).gaps;
  assert.equal(missing.length, 3);
  for (const marker of ['WORKBENCH.md', 'T-04', 'Baseline.png']) {
    assert.ok(missing.some(gap => gap.includes(marker)));
  }
});

test('trace distinguishes design pointers from verdicts across backend and product work', () => {
  const output = execFileSync(process.execPath, ['scripts/project-trace.mjs', 'HEAD', 'XCON-04', 'R-101'],
    { encoding: 'utf8', windowsHide: true });
  assert.match(output, /未执行验收.*现行契约.*可替换的做法/);
  assert.match(output, /XCON-04.*原空查询失效/);
  assert.match(output, /DSH-Atlas456-Baseline.png .*只读原型/);
});
