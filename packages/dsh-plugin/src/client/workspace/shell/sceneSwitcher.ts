// Pure VNode builders for the single-viewer multi-scene switcher.
// Labels come strictly from authorized observation facts or fixed UI copy;
// no user-entered free text is stored or rendered.
import type { AtlasH } from '../../atlas/icons.ts';
import { msg, term } from '../i18n/locale.ts';
import type { ObservationContext } from '../session/observation.ts';
import { workScopeLabel } from '../domain/personal.ts';
import { icon } from './ui.ts';

export type SceneTabItem = {
  id: string;
  active: boolean;
  label: string;
  badge?: string;
};

// Derive a compact, authorized fact-only caption for a scene tab.
export function deriveSceneLabel(context: ObservationContext | undefined, index: number): string {
  const selected = context?.selected;
  if (selected?.id) return selected.id;
  if (selected?.req) return selected.req;
  const scope = context?.workScope;
  if (scope) return term(workScopeLabel[scope]);
  return index === 0 ? msg('默认现场') : msg('工作现场 ') + (index + 1);
}

// Compact "+" control rendered in the header/toolbar even when only one scene
// exists so default single-scene load adds zero extra vertical chrome.
export function renderNewSceneButton(h: AtlasH, canCreate: boolean, onCreate: () => void) {
  return h('button', {
    type: 'button',
    className: 'wn-ctl wn-scene-new',
    'data-scene-new': '',
    'aria-label': msg('新建工作现场'),
    'data-tip': msg('新建工作现场'),
    disabled: !canCreate,
    onClick: onCreate,
  }, icon(h, 'plus', 15));
}

// Horizontal tab strip shown only once the user has opened more than one scene.
export function renderSceneBar(
  h: AtlasH,
  scenes: readonly SceneTabItem[],
  canCreate: boolean,
  onSwitch: (id: string) => void,
  onCreate: () => void,
  onClose: (id: string) => void,
) {
  if (scenes.length <= 1) return null;
  const canClose = scenes.length > 1;
  return h('div', {
    className: 'wn-scene-bar',
    'data-scene-bar': '',
    role: 'region',
    'aria-label': msg('工作现场'),
  },
  // Tabs sit in their own tablist; the close and "+" controls stay outside it.
  // `display: contents` keeps the bar's flex layout unchanged.
  h('div', { className: 'wn-scene-tabs', role: 'tablist', 'aria-label': msg('工作现场'), style: { display: 'contents' } },
  ...scenes.map(scene => h('div', {
    key: scene.id,
    className: 'wn-scene-item',
    role: 'presentation',
    'data-scene-active': scene.active ? 'true' : 'false',
  },
  h('button', {
    type: 'button',
    className: 'wn-scene-tab',
    role: 'tab',
    'data-scene-tab': scene.id,
    'aria-selected': String(scene.active),
    'data-tip': msg('切换工作现场'),
    onClick: () => onSwitch(scene.id),
  },
  h('span', { className: 'wn-scene-label' }, scene.label),
  scene.badge ? h('b', { className: 'wn-scene-badge' }, scene.badge) : null),
  canClose && h('button', {
    type: 'button',
    className: 'wn-scene-close',
    'data-scene-close': scene.id,
    'aria-label': msg('关闭工作现场'),
    'data-tip': msg('关闭工作现场'),
    onClick: (event: Event) => {
      event.stopPropagation();
      onClose(scene.id);
    },
  }, icon(h, 'close', 12)))),
  ),
  h('button', {
    type: 'button',
    className: 'wn-ctl wn-scene-new',
    'data-scene-new': '',
    'aria-label': msg('新建工作现场'),
    'data-tip': msg('新建工作现场'),
    disabled: !canCreate,
    onClick: onCreate,
  }, icon(h, 'plus', 14)));
}
