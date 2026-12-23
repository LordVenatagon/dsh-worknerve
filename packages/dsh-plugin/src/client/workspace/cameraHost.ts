import type { CameraDriver, CameraHost } from './camera.ts';

// Only the mounted browser adapter can inspect controls or schedule frames.
export function cameraHost(root: HTMLElement, nav: CameraDriver): CameraHost {
  return {
    get width() { return root.clientWidth; },
    get rail() { return root.querySelector<HTMLElement>('[data-rail-size]')?.offsetWidth; },
    get scroll() { return root.querySelector('[data-work-scroll]')?.scrollTop; },
    scrollBy: top => root.querySelector('[data-work-scroll]')?.scrollBy({ top }),
    tick(id) {
      const pin = root.querySelector<HTMLElement>('[data-tick="' + CSS.escape(id) + '"] i')?.getBoundingClientRect();
      return pin && { x: pin.left + pin.width / 2, y: pin.top + pin.height / 2 };
    },
    now: () => performance.now(),
    frame: fn => requestAnimationFrame(fn),
    cancel: id => cancelAnimationFrame(id),
    origin() {
      const tree = root.getRootNode() as Document | ShadowRoot | undefined;
      const active = tree?.activeElement as HTMLElement | null;
      const data = active && root.contains(active) ? active.dataset : undefined;
      // Multiple controls can lead to the same object. Keep its exact opener
      // only in this live view. Persist just the validated object id.
      const list = data?.layerItem && active?.closest<HTMLElement>('[data-return-layer]')?.dataset;
      const layer = data?.layerReq ?? (list && list.returnLayer);
      const focus = layer ?? data?.tick ?? data?.record ?? data?.place ?? data?.returnGroup;
      const group = data?.returnGroup ?? (data?.stageGroup && data.place);
      const attr = (name: string, value: string) => '[data-' + name + '="' + CSS.escape(value) + '"]';
      let opener: string | string[] | undefined = group ? 'button[data-stage-group]' + attr('place', group)
        : data?.returnList ? 'button' + attr('stage-list', data.returnList) : undefined;
      if (layer) {
        // The menu is gone on return. Prefer the same group, then the row
        // and finally the requirement if the visible layers have changed.
        const label = list ? list.returnLabel : data?.label;
        opener = ['button' + attr('layer-row', layer), 'button' + attr('label', layer) + attr('place', layer)];
        if (label) opener.unshift('button:not([tabindex="-1"])' + attr('layer-req', layer) + attr('label', label));
      }
      if (!opener && data && active) {
        for (const name of ['record-group', 'context-stage', 'stage-start', 'phase-field', 'stage-open', 'stage-time', 'duration', 'deadline', 'planned', 'plan-caption', 'label', 'pin', 'current', 'overview-stage', 'range-edge', 'source-day', 'stage-risk', 'mine-task']) {
          const value = active.getAttribute('data-' + name);
          if (!value) continue;
          opener = 'button' + attr(name, value) + (data.place ? attr('place', data.place) : '');
          break;
        }
      }
      return { focus, opener };
    },
    focus(key, marker, opener, current) {
      const restore = () => {
        if (!current()) return;
        // Closing a detail rail can replace the overview controls. Wait for
        // ResizeObserver to project them into the restored viewport.
        const plane = root.querySelector<HTMLElement>('[data-plane]');
        if (plane?.clientWidth && plane.clientHeight
            && (plane.clientWidth !== nav.d.width || plane.clientHeight !== nav.d.height)) {
          requestAnimationFrame(restore);
          return;
        }
        const id = key && CSS.escape(key);
        const located = marker && root.querySelector<HTMLElement>('button[data-located="' + CSS.escape(marker) + '"]');
        let origin: HTMLElement | null = null;
        if (opener) for (const selector of Array.isArray(opener) ? opener : [opener]) {
          origin = root.querySelector<HTMLElement>(selector);
          if (origin) break;
        }
        // A layer may have hidden the opener. Prefer its visible parent,
        // preserving both the restored viewport and a useful Tab position.
        const node = key && nav.nodes.get(key);
        const parent = nav.local?.branch?.id ?? nav.local?.stage.id
          ?? (node && nav.whole && node.phase) ?? (node && node.req);
        const el = origin || located || id && (root.querySelector<HTMLElement>('button[data-record="' + id + '"]')
          ?? root.querySelector<HTMLElement>('button[data-tick="' + id + '"]')
          ?? root.querySelector<HTMLElement>('button[data-place="' + id + '"]:not([tabindex="-1"])')
          ?? root.querySelector<HTMLElement>('button[data-place="' + id + '"]'))
          || parent && root.querySelector<HTMLElement>('button[data-label="' + CSS.escape(parent) + '"]');
        // The all-requirements dialog and the aligned index share object ids.
        // An offscreen duplicate would pan the restored map via its onFocus.
        // Return focus to the dialog opener and leave Tab navigation intact.
        const row = el && el.closest('.wn-aligned .wn-entry');
        if (row && row.parentElement) {
          const box = row.getBoundingClientRect(), clip = row.parentElement.getBoundingClientRect();
          const center = box.top + box.height / 2;
          if (center < clip.top || center > clip.bottom) {
            (root.querySelector<HTMLElement>('.wn-all') ?? root).focus({ preventScroll: true });
            return;
          }
        }
        (el || root).focus({ preventScroll: true });
      };
      requestAnimationFrame(restore);
    }
  };
}
