import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildBuiltinNextGenRevision } from '@worknerve/dsh-plugin/backend';
import { CameraDriver } from '../../packages/dsh-plugin/src/client/workspace/camera/camera.ts';
import { day } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { unit } from '../../packages/dsh-plugin/src/client/workspace/domain/geometry.ts';
import { layerPreview } from '../../packages/dsh-plugin/src/client/workspace/layers/layerIntent.ts';
import { composeLayers, indexLayers } from '../../packages/dsh-plugin/src/client/workspace/layers/layerModel.ts';
import { factsForGroup } from '../../packages/dsh-plugin/src/client/workspace/layers/layerView.ts';
import { projectSource } from './nextgen-project-source.mjs';

function setup() {
  const v = projectSource(buildBuiltinNextGenRevision(1));
  const nav = new CameraDriver(v, () => assert.fail('preview moved the camera'));
  nav.c = { ...nav.c, x: day('2026-12-16') * unit };
  const index = indexLayers(v, nav.world.today.readings.byReq, []);
  const visible = new Set(nav.visible.map(route => route.row.r.id));
  const ui = enabled => ({ h, v, nav, layers: composeLayers(index, visible, enabled) });
  const tip = dataset => ({ anchor: { dataset, isConnected: true }, camera: nav.c, world: nav.world,
    size: nav.d, id: 'test', x: 2, top: 25, bottom: 55 });
  const render = (dataset, enabled = null) => renderToStaticMarkup(layerPreview(ui(enabled), tip(dataset)));
  return { ui, tip, render };
}

test('a stage, its short label and current-stage shortcut show only the selected facts and keep time provenance', () => {
  const { render } = setup();
  const stage = { stageSpan: 'PH-104-4' };
  const all = render(stage);
  assert.equal(render({ current: 'R-104' }), all);
  assert.equal(render({ shortSpan: 'PH-104-4' }), all);
  assert.match(all, /阶段计划 12\/13 – 12\/16 · 实际开始 12\/13 09:00 · 结束未知/);
  assert.match(all, /数据一致性检查.*未通过.*异常回退演练.*受阻/);
  assert.equal(all.match(/data-preview-fact=/g).length, 2);
  const docs = render(stage, ['documents']);
  assert.match(docs, /data-preview-fact="DOC-104-/);
  assert.doesNotMatch(docs, /未通过|异常回退演练/);
  const none = render(stage, []);
  assert.match(none, /阶段计划/);
  assert.doesNotMatch(none, /data-preview-fact/);
  assert.match(render({ shortSpan: 'PH-108-1' }), /任务覆盖 12\/15 10:00 – 12:00/);
});

test('only the hit group or change is previewed, with no fallback to a hidden or later record', () => {
  const { ui, render } = setup();
  const enabled = ['activity', 'documents'];
  const group = { layerReq: 'R-104', layerGroup: '0' };
  const items = factsForGroup(ui(enabled), group.layerReq, 0);
  assert.ok(items.length > 0);
  const html = render(group, enabled);
  assert.deepEqual([...html.matchAll(/data-preview-fact="([^"]+)"/g)].map(m => m[1]),
    items.slice(0, 2).map(f => f.target.id));
  assert.ok(html.includes(items[0].stamp));
  assert.equal(render({ ...group, layerGroup: '500' }), '');
  const change = { change: 'R-101', located: 'R-101/change/0' };
  assert.match(render(change), /12\/18 → 12\/20/);
  assert.equal(render(change, ['tasks']), '');
  assert.equal(render({ ...change, change: 'R-104' }), '');
});

test('a preview flips at the edge and cannot survive a replaced camera, revision, or removed target', () => {
  const { ui, tip } = setup();
  const scene = ui(null), target = tip({ requirement: 'R-104' });
  const { width, height } = scene.nav.d;
  assert.ok(layerPreview(scene, target).props.style.top > target.bottom);
  const edge = layerPreview(scene, { ...target, top: height - 30, bottom: height, x: width }).props.style;
  assert.ok(edge.bottom > 30 && edge.left + edge.width < width);
  for (const field of ['camera', 'world', 'size'])
    assert.equal(layerPreview(scene, { ...target, [field]: { ...target[field] } }), null);
  target.anchor.isConnected = false;
  assert.equal(layerPreview(scene, target), null);
  assert.equal(scene.nav.stack.length, 0);
});
