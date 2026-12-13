import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Read only the pinned design, never the proposed task, diff or implementation.
const structure = 'docs/architecture/software/STRUCTURE.md';
const adapterMatrix = 'docs/adapter/T02-ACCEPTANCE-MATRIX.md';
const sources = [
  'docs/architecture/software/*.md', 'docs/adapter/ED-*.md',
  'docs/PERCEPTION-ARCHITECTURE.md', 'docs/BUSINESS-CONTEXT.md',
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
  const lines = git('grep', '--no-color', '-n', '-E', '^(\\| *[A-Z][A-Z0-9-]*[0-9] *\\||#{1,6} )',
    commit, '--', ...sources);
  return { commit, ...collectRows(lines, selectors) };
}

export function collectRows(lines, selectors) {
  const rows = new Map();
  const missing = new Set(selectors);
  let inDetailedCases = false;
  for (const line of lines.split(/\r?\n/)) {
    const match = line.match(/^[a-f0-9]{40}:([^:]+):(\d+):(.+)$/);
    if (!match) continue;
    const [, path, number, text] = match;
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
    rows.get(id).push({ path, line: Number(number), text });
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
    console.log('设计原文定位，需复核上下文、阶段及实际行为。未执行验收。', result.commit);
    for (const entries of Object.values(result.rows)) {
      for (const row of entries) console.log(row.path + ':' + row.line, row.text);
    }
    for (const gap of result.gaps) console.error(gap);
    if (result.gaps.length) process.exitCode = 2;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
