// Keyboard routing and pane focus of one mounted surface. The listener sits
// in the capture phase on the document so the native DSH sidebar, which keeps
// focus after opening a panel, still reaches the map shortcuts. Every map
// command is issued through the observation session.
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import type { Target } from '../domain/data.ts';
import { canCompare } from '../map/compare.ts';
import { readerButton, restoreList, type ListPlace } from '../session/listReturn.ts';
import type { Menu } from './sourceStatus.ts';
import type { ObservationSession } from '../session/observation.ts';
import type { ZoomAxis } from '../camera/viewport.ts';

export interface SurfaceKeyboardInput {
  session: ObservationSession;
  root: { current: HTMLElement | null };
  menu: Menu;
  detail: Target | undefined;
  detailCount: number;
  reading: boolean;
  local: boolean;
  activeAxis: ZoomAxis;
  // Pixels in one world unit at the current lens, for arrow-key panning.
  px: number;
  results: readonly Target[];
  pick: Target | undefined;
  cursor: number;
  setCursor: (update: (index: number) => number) => void;
  returning: { current: ListPlace | undefined };
  toggle: (name: Menu) => void;
  previous: () => void;
  open: (t: Target) => void;
  visit: (t: Target) => void;
  toggleCompare: (t: Target) => void;
  hideTip: () => void;
  onFocusOmni?: () => void;
}

export function useSurfaceKeyboard(React: WorkbenchReact, input: SurfaceKeyboardInput) {
  const { session, root, menu, detail, detailCount, returning } = input;
  const layout = React.useLayoutEffect ?? React.useEffect;
  const navKeys = (e: KeyboardEvent) => {
    const { reading, local, activeAxis, px, results, pick, setCursor, toggle, previous, open, visit, toggleCompare, hideTip, onFocusOmni } = input;
    const key = e.key;
    const picker = (e.target as Element).closest('.wn-language');
    if (picker && (picker.querySelector('[role=menu]') || ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key))) return;
    const field = (e.target as Element).closest('input,textarea,select,[contenteditable]');
    if (field && key !== 'Tab' && menu !== 'search' && !(key === 'Escape' && menu)) return;
    if (key === 'Tab' && (menu || detail)) {
      const options = [...root.current!.querySelectorAll<HTMLElement>('[data-pane] :is(button:enabled,input,select,textarea,summary,[tabindex="0"])')];
      const end = options.at(-1);
      if (e.shiftKey && e.target === options[0]) end?.focus();
      else if (!e.shiftKey && e.target === end) options[0]?.focus();
      else return;
    } else if ((e.ctrlKey || e.metaKey) && key.toLowerCase() === 'k') {
      if (onFocusOmni) onFocusOmni();
      else toggle('search');
    }
    else if (key === 'Escape') { hideTip(); previous(); }
    else if (menu === 'search') {
      if (key === 'ArrowDown' || key === 'ArrowUp') setCursor(i => Math.max(0, Math.min(results.length - 1, i + (key === 'ArrowDown' ? 1 : -1))));
      else if (key === 'Enter' && pick && !e.isComposing && (e.target as HTMLElement).tagName === 'INPUT') {
        if ((e.ctrlKey || e.metaKey) && canCompare(pick.kind)) toggleCompare(pick);
        else visit(pick);
      }
      else return;
    } else if (reading && ['Home', 'End', 'PageDown', 'PageUp', 'ArrowUp', 'ArrowDown', ' '].includes(key)
      && !e.ctrlKey && !e.metaKey && (key !== ' ' || !(e.target as Element).closest('button'))) {
      const area = root.current?.querySelector<HTMLElement>('.wn-reading-space .wn-reading');
      if (area) {
        const step = key.startsWith('Arrow') ? 56 : area.clientHeight * .85;
        area.scrollTop = key === 'Home' ? 0 : key === 'End' ? area.scrollHeight
          : area.scrollTop + (key.endsWith('Up') || (key === ' ' && e.shiftKey) ? -step : step);
      }
    } else if (key === 'Backspace' && !menu) previous();
    // Recenter/fit are map commands: while reading an Inspector they close
    // the reading context and return the map, instead of being ignored.
    else if (detail && !menu && key === 'Home') { hideTip(); session.reset(); }
    else if (detail && !menu && key === '0') { hideTip(); session.fit(); }
    else if (menu || detail || e.ctrlKey || e.metaKey) return;
    else if (key === '/' || key === 'i') toggle('search');
    else if (key === 'f') session.fit();
    else if (e.altKey && key === 'ArrowLeft') previous();
    else if (key === '?') toggle('help');
    else if (key === '0') session.fit();
    else if (key === '[' || key === ']') session.zoom(session.camera!.middle, key === ']' ? 1.25 : .8, 'time');
    else if (key === '+' || key === '=' || key === '-') session.zoomStep(key === '-' ? .8 : 1.25, activeAxis);
    else if (e.shiftKey && local && (key === 'ArrowLeft' || key === 'ArrowRight')) {
      if (!e.repeat) session.adjacent(key === 'ArrowLeft' ? -1 : 1);
    }
    else if (key === 'ArrowLeft' || key === 'ArrowRight') session.pan(px * (key === 'ArrowLeft' ? -3 : 3), 0);
    else if (key === 'ArrowUp' || key === 'ArrowDown') session.pan(0, (key === 'ArrowUp' ? -1 : 1) * 110);
    else if (key === 'Home') session.reset();
    else {
      const selected = session.camera!.selected;
      if (key === 'Enter' && e.target === root.current && selected) open(selected);
      else return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  const keys = React.useRef(navKeys);
  keys.current = navKeys;
  React.useEffect(() => {
    const el = root.current!;
    const key = (e: KeyboardEvent) => {
      if (!el.isConnected || !el.getClientRects().length || !(e.target instanceof Node)) return;
      if (!el.contains(e.target) && e.target !== document.body) return;
      keys.current(e);
    };
    document.addEventListener('keydown', key, true);
    return () => document.removeEventListener('keydown', key, true);
  }, []);
  layout(() => {
    if (!menu && !detail) return;
    const box = root.current?.querySelector<HTMLElement>('[data-pane]');
    const place = menu && returning.current;
    returning.current = undefined;
    const item = place && box && restoreList(box, place);
    const trigger = detail && box && session.reader.focus && readerButton(box, session.reader.focus);
    session.reader.focus = undefined;
    const field = box?.querySelector<HTMLElement>('input,button');
    (item || trigger || field || box)?.focus({ preventScroll: true });
  }, [menu, detail?.kind, detail?.kind === 'change' ? detail.revision : detail?.id,
    detail?.revision, !!detail?.cluster, detailCount]);
}
