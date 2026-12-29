import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { project } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import {
  applyCanvasArrangement,
  DEFAULT_ARRANGEMENT,
  describeArrangement,
  isDefaultArrangement,
  isPureArrangementCommand,
  parseArrangementIntent
} from '../../packages/dsh-plugin/src/client/workspace/domain/arrangement.ts';
import { createFloatingSessionBar } from '../../packages/dsh-plugin/src/client/workspace/shell/copilot/FloatingSessionBar.ts';

const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)));

function walkTs(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkTs(full, out);
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

function makeSampleView() {
  const base = buildBuiltinNextGenRevision(1);
  return project({
    ...base,
    schema: 'worknerve.nextgen.workspace.v1',
    version: base.sourceRevision,
    digest: 'wave4-arr-digest'
  }, { personId: 'P-ZHOU', binding: 'synthetic-demo', label: '合成演示身份' });
}

function makeSparseView() {
  const base = buildBuiltinNextGenRevision(1);
  return project({
    ...base,
    requirements: base.requirements.slice(0, 3),
    schema: 'worknerve.nextgen.workspace.v1',
    version: base.sourceRevision,
    digest: 'wave4-sparse-digest'
  }, { personId: 'P-ZHOU', binding: 'synthetic-demo', label: '合成演示身份' });
}

function createStubReact() {
  const states = [];
  let cursor = 0;
  const reset = () => { cursor = 0; };
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children: children.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false) };
    },
    useState(init) {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = typeof init === 'function' ? init() : init;
      return [states[idx], next => {
        states[idx] = typeof next === 'function' ? next(states[idx]) : next;
      }];
    },
    useRef(init) {
      const idx = cursor++;
      if (!(idx in states)) states[idx] = { current: init };
      return states[idx];
    },
    useEffect() {},
    useSyncExternalStore(_sub, getSnap) {
      return getSnap();
    }
  };
  return { React, reset };
}

function findNodes(node, pred, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (pred(node)) out.push(node);
  for (const ch of node.children ?? []) findNodes(ch, pred, out);
  return out;
}

test('RM-03: parseArrangementIntent & applyCanvasArrangement handle risk sort, grouping, focus/dim, sparse adaptation, and 1-click reset', () => {
  const view = makeSampleView();
  const sparse = makeSparseView();

  const riskIntent = parseArrangementIntent('按风险置顶', view);
  assert.ok(riskIntent && !riskIntent.isReset);
  assert.equal(isPureArrangementCommand('按风险置顶'), true);
  assert.equal(isPureArrangementCommand('为什么 R-101 有风险？'), false);
  const riskApplied = applyCanvasArrangement(view.rows, view, riskIntent.spec, view.today);
  assert.equal(riskApplied.slots.length, view.rows.length);
  assert.ok(riskApplied.orderedRows[0].late || riskApplied.orderedRows[0].blocked.length > 0, 'Top row under risk-first must be late or blocked');

  const sparseApplied = applyCanvasArrangement(sparse.rows, sparse, riskIntent.spec, sparse.today);
  assert.equal(sparseApplied.sparseAdapted, true, '3 rows in auto density should trigger sparseAdapted');

  const ownerIntent = parseArrangementIntent('按负责人分组', view);
  assert.ok(ownerIntent);
  const ownerApplied = applyCanvasArrangement(view.rows, view, ownerIntent.spec, view.today);
  assert.ok(ownerApplied.groupHeaders.length >= 2, 'Expected multiple owner groups');

  const sysIntent = parseArrangementIntent('按系统分组', view);
  assert.ok(sysIntent);
  const sysApplied = applyCanvasArrangement(view.rows, view, sysIntent.spec, view.today);
  assert.ok(sysApplied.groupHeaders.length >= 2, 'Expected multiple system groups');

  const onlyRisk = parseArrangementIntent('只看阻塞风险', view);
  assert.ok(onlyRisk);
  const onlyRiskApplied = applyCanvasArrangement(view.rows, view, onlyRisk.spec, view.today);
  assert.ok(onlyRiskApplied.orderedRows.length > 0 && onlyRiskApplied.orderedRows.length <= view.rows.length);
  assert.equal(onlyRiskApplied.slots.length, view.rows.length);

  const firstTitleToken = view.rows[0].r.id;
  const kwIntent = parseArrangementIntent(`聚焦 ${firstTitleToken}`, view);
  assert.ok(kwIntent);
  const kwApplied = applyCanvasArrangement(view.rows, view, kwIntent.spec, view.today);
  assert.equal(kwApplied.matchedIds.has(firstTitleToken), true);
  assert.equal(kwApplied.dimmedIds.size, view.rows.length - 1);
  assert.equal(kwApplied.orderedRows[0].r.id, firstTitleToken);

  const resetIntent = parseArrangementIntent('恢复默认骨架', view);
  assert.ok(resetIntent && resetIntent.isReset);
  assert.equal(isDefaultArrangement(resetIntent.spec), true);
  assert.equal(describeArrangement(DEFAULT_ARRANGEMENT, 'zh'), '默认骨架');
});

test('RM-02 & RM-04: FloatingSessionBar renders lively capsule + lightweight insight card (NO bulky chat drawer) & 0 raw <select> across entire workspace', () => {
  const view = makeSampleView();
  const { React, reset } = createStubReact();
  const useFloating = createFloatingSessionBar(React);
  const appliedSpecs = [];

  const renderOnce = () => {
    reset();
    return useFloating({
      v: view,
      search: () => [],
      language: 'zh',
      arrangement: DEFAULT_ARRANGEMENT,
      onApplyArrangement: spec => { appliedSpecs.push(spec); },
      onVisit: () => {},
      onOpenStandalone: () => {}
    });
  };

  const first = renderOnce();
  assert.ok(first.bar, 'Expected lively floating capsule bar');
  assert.equal(first.panel, null, 'Must NEVER render bulky bottom wn-copilot-split chat history panel');

  const inputNode = findNodes(first.bar, n => n.props?.['data-omni-input'] === '')[0];
  assert.ok(inputNode);
  inputNode.props.onFocus();

  const second = renderOnce();
  const riskChip = findNodes(second.bar, n => n.props?.['data-quick-arrange'] === 'risk-first')[0];
  assert.ok(riskChip, 'Expected quick arrangement chip when capsule focused');
  riskChip.props.onClick();
  assert.equal(appliedSpecs.length, 1);

  const third = renderOnce();
  assert.equal(third.panel, null, 'Even with active insight, panel must remain null (no bulky drawer)');
  const insight = findNodes(third.bar, n => n.props?.['data-fb-insight'] === '')[0];
  assert.ok(insight, 'Expected lightweight floating insight card (.wn-fb-insight)');
  const splitPanels = findNodes(third.bar, n => n.props?.['data-copilot-split'] === '');
  assert.equal(splitPanels.length, 0, 'Must never render legacy wn-copilot-split drawer');

  // Static RM-04 guard: 0 raw native <select> elements across entire workspace UI
  const workspaceRoot = resolve(ROOT, 'packages/dsh-plugin/src/client/workspace');
  const rawSelectHits = [];
  for (const file of walkTs(workspaceRoot)) {
    const lines = readFileSync(file, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (/\bh\(\s*['"]select['"]|<select\b/.test(line)) {
        rawSelectHits.push(`${file}:${idx + 1}: ${line.trim()}`);
      }
    });
  }
  assert.deepEqual(rawSelectHits, [], `Found raw native <select> elements in workspace:\n${rawSelectHits.join('\n')}`);

  // Static guard: 0 React.useCallback / React.useMemo in FloatingSessionBar.ts
  const src = readFileSync(resolve(workspaceRoot, 'shell/copilot/FloatingSessionBar.ts'), 'utf8');
  assert.equal(/React\.use(Callback|Memo)\b/.test(src), false, 'FloatingSessionBar must not use React.useCallback/useMemo');
});
