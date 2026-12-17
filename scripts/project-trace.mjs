import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Read only the pinned design, never the proposed task, diff or implementation.
const structure = 'docs/architecture/software/STRUCTURE.md';
const adapterMatrix = 'docs/adapter/T02-ACCEPTANCE-MATRIX.md';
const sources = [
  'docs/architecture/software/*.md', 'docs/adapter/ED-*.md',
  'docs/PRODUCT-VISION.md', 'docs/PERCEPTION-ARCHITECTURE.md', 'docs/BUSINESS-CONTEXT.md',
  adapterMatrix, 'docs/FIRST-RELEASE-GATES.md', 'docs/PRODUCT-ROADMAP.md',
];
const git = (...args) => execFileSync('git', args, {
  encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, windowsHide: true,
});

export function traceDesign(revision, selectors) {
  if (!/^(HEAD|[a-f0-9]{40})$/.test(revision) || !selectors.length ||
      !selectors.every(s => /^[A-Z][A-Z0-9]*(-[A-Z0-9]+)*$/.test(s))) {
    throw new Error('Usage: pnpm project:trace <full-design-SHA|HEAD> <ID or family> [...]');
  }
  const commit = git('rev-parse', '--verify', revision + '^{commit}').trim();
  const scenario = selectors.includes('R-101');
  const pattern = '^(' + (scenario ? '\\| F3 |\\*\\*|<a id="dsh-first"|观察层级|' : '') +
    '\\| *[A-Z][A-Z0-9-]*[0-9] *\\||#{1,6} )';
  const lines = git('grep', '--no-color', '-n', '-E', pattern, commit, '--', ...sources);
  const result = collectRows(lines, selectors.filter(id => id !== 'R-101'));
  if (scenario) {
    const files = git('ls-tree', '-r', '--name-only', commit, '--', ...atlasFiles);
    const { rows, gaps } = traceReschedule(lines, files.trim().split(/\r?\n/));
    result.rows['R-101'] = rows;
    result.gaps.push(...gaps);
  }
  return { commit, ...result };
}

const atlasFiles = [
  'baseline/DSH-Handoff-4.5.6/baseline/DSH-Workbench-Scope-Atlas-4.5.6.html',
  'baseline/DSH-Handoff-4.5.6/references/DSH-Atlas456-Baseline.png',
];

// R-101 crosses unnumbered prose and a visual reference. A mention in another
// document must not hide a missing source. These are pointers, not acceptance.
export function traceReschedule(lines, files) {
  const rows = [];
  const gaps = [];
  const gates = 'docs/FIRST-RELEASE-GATES.md';
  const anchors = [
    ['docs/PRODUCT-VISION.md', '观察层级'],
    ['docs/PRODUCT-ROADMAP.md', '<a id="dsh-first">'],
    ['docs/architecture/software/README.md', '| F3 业务与产品实现 |'],
    [structure, '##### 6.5.1 第一轮：R-101'],
    ['docs/architecture/software/ENGINEERING.md', '#### 6.7.3 测试如何实际执行（复用 R-101'],
    [gates, '### 固定贯穿业务场景'],
    ['docs/architecture/software/WORKBENCH.md', '**真实业务调用例（FR 合成 R-101）'],
    ...['T-01', 'T-04', 'N-06', 'A-06'].map(id => [gates, '| ' + id + ' |']),
  ];
  const entries = lines.split(/\r?\n/).map(parseLocation).filter(Boolean);
  for (const [path, prefix] of anchors) {
    const matches = entries.filter(row => row.path === path && row.text.startsWith(prefix));
    if (matches.length !== 1) gaps.push('R-101 原文缺失或重复 ' + path + ' ' + prefix);
    rows.push(...matches);
  }
  for (const path of atlasFiles) {
    if (files.includes(path)) rows.push({ path, text: 'Atlas 4.5.6 只读原型，供能力与体验对照' });
    else gaps.push('R-101 未找到 ' + path);
  }
  return { rows, gaps };
}

function parseLocation(line) {
  const match = line.match(/^[a-f0-9]{40}:([^:]+):(\d+):(.+)$/);
  if (match) return { path: match[1], line: Number(match[2]), text: match[3] };
}

export function collectRows(lines, selectors) {
  const rows = new Map();
  const missing = new Set(selectors);
  let inDetailedCases = false;
  for (const line of lines.split(/\r?\n/)) {
    const row = parseLocation(line);
    if (!row) continue;
    const { path, text } = row;
    // T02 §2 is a discovery index. Only §3 specifies the extra case expectations.
    if (path === adapterMatrix) {
      if (text.startsWith('## ')) inDetailedCases = text.startsWith('## 3. MAP');
      if (!inDetailedCases || !/^\| *MAP-\d+ *\|/.test(text)) continue;
    }
    const id = text.match(/^\| *([A-Z][A-Z0-9-]*\d) *\|/)?.[1] ??
      text.match(/^#{1,6} +(?:[\d.]+ +)?([A-Z][A-Z0-9]*-[A-Z]*\d+)(?: |$)/)?.[1];
    if (!id) continue;
    const family = id.replace(/-?\d+$/, '');
    if (!selectors.includes(id) && !selectors.includes(family)) continue;
    missing.delete(id);
    missing.delete(family);
    if (!rows.has(id)) rows.set(id, []);
    rows.get(id).push(row);
  }

  // J06 F5 names XCON-01…30. J03 keeps inputs and interface obligations in separate tables.
  const gaps = [...missing].map(key => key + ' 未找到原文');
  const cases = selectors.includes('XCON')
    ? Array.from({ length: 30 }, (_, i) => 'XCON-' + String(i + 1).padStart(2, '0'))
    : [...rows.keys()].filter(id => /^XCON-\d+$/.test(id));
  for (const id of cases) {
    const entries = (rows.get(id) ?? []).filter(row => row.path === structure);
    for (const [width, label] of [[3, '场景'], [5, '接口']]) {
      const matches = entries.filter(row => {
        const cells = row.text.split('|').slice(1, -1);
        return cells.length === width && cells.every(cell => cell.trim());
      });
      if (matches.length !== 1) gaps.push(id + ' ' + label + '行缺失或重复');
    }
  }
  return { rows: Object.fromEntries(rows), gaps };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = traceDesign(process.argv[2], process.argv.slice(3));
    console.log('设计原文定位，未执行验收。核对适用阶段与现行契约，区分必须保障的结果和可替换的做法。', result.commit);
    for (const entries of Object.values(result.rows)) {
      for (const row of entries) console.log(row.line ? row.path + ':' + row.line : row.path, row.text);
    }
    for (const gap of result.gaps) console.error(gap);
    if (result.gaps.length) process.exitCode = 2;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
