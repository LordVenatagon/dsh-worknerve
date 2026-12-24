import type { Target } from '../domain/data.ts';
import type { RecordPosition } from './recordWindow.ts';
import type { Summary } from '../domain/signals.ts';

// Exact references and geometry only. These origins never go into scene
// storage. The authorized list is rendered again before resolving focus.
export type ListPlace = { target?: Target; index: number; top: number; offset?: number; locating?: boolean };
export type ListTrip =
  | { menu: 'mine'; place: ListPlace; req?: string }
  | { menu: 'updates'; place: ListPlace; source?: ListPlace; summary: Summary; window: RecordPosition };

export type ReaderPosition = {
  key: string; top: number; index: number; seek: boolean; proofOpen?: boolean;
  anchor?: { trigger: ReaderTrigger; offset: number };
};
export type ReaderTrigger = { object: string } | { event: string } | { action: 'actual' | 'plan' | 'place' };
export type ReaderTrip = { path: Target[]; offsets: Map<number, ReaderPosition>; trigger: ReaderTrigger; list?: ListTrip };

export function readerButton(pane: HTMLElement, trigger: ReaderTrigger) {
  if ('action' in trigger) return pane.querySelector<HTMLElement>('[data-reader-action="' + trigger.action + '"]');
  if ('event' in trigger) return pane.querySelector<HTMLElement>('[data-visit-event="' + CSS.escape(trigger.event) + '"]');
  const id = CSS.escape(trigger.object);
  return pane.querySelector<HTMLElement>('[data-target="' + id + '"],[data-edition="' + id + '"]');
}

// New records above a quotation can move it even when scrollTop is
// unchanged. Keep the focused row or the row nearest the reading center.
// At the top, leave the incoming update visible unless a row has focus.
export function activityAnchor(area: HTMLElement): ReaderPosition['anchor'] {
  if (!area.scrollTop && !area.contains(document.activeElement)) return;
  const frame = area.getBoundingClientRect();
  let best: ReaderPosition['anchor'], distance = Infinity;
  for (const item of area.querySelectorAll<HTMLElement>('[data-target],[data-visit-event]')) {
    const focused = item === document.activeElement;
    if (!focused && !area.scrollTop) continue;
    const rect = item.getBoundingClientRect();
    if (rect.bottom <= frame.top || rect.top >= frame.bottom) continue;
    const d = Math.abs(rect.top + rect.bottom - frame.top - frame.bottom);
    if (!focused && d >= distance) continue;
    const event = item.dataset.visitEvent;
    best = { trigger: event ? { event } : { object: item.dataset.target! }, offset: rect.top - frame.top };
    if (focused) break;
    distance = d;
  }
  return best;
}

export const keepWindow = (summary: Summary, position: RecordPosition) =>
  summary.kind === 'activity' || !!(position.filter || position.group || position.start);

export function rememberReader(path: Target[], offsets: Map<number, ReaderPosition>, list: ListTrip | undefined,
  trigger: ReaderTrigger): ReaderTrip | undefined {
  const current = path.at(-1);
  if (!current) return;
  // One-step checks from the map and plain day summaries go straight
  // back. Retain a reading that took work to reach or would lose progress.
  const fromList = list?.menu === 'mine' || (list && keepWindow(list.summary, list.window));
  const reading = offsets.get(path.length);
  const nested = path.slice(0, -1).some(t => t.kind === 'document' || t.kind === 'change');
  if (!('event' in trigger) && !fromList && !nested && !reading?.proofOpen && !reading?.top
      && !current.match && current.kind !== 'evidence' && current.kind !== 'activity') return;
  return { path, offsets: new Map(offsets), list, trigger };
}

// The bookmark captures a locator, never the old component render or view.
// Resolve it with the current authorized projection after returning.
export const onCameraReturn = <T,>(callback: { current: (trip: T) => void }, trip?: T) =>
  trip && (() => callback.current(trip));
function controls(pane: HTMLElement, locating?: boolean) {
  if (locating) return [...pane.querySelectorAll<HTMLElement>('[data-locate-reading]')];
  return [...pane.querySelectorAll<HTMLElement>('[data-reading],[data-signal],[data-mine-task],[data-personal-pending]')];
}
function matches(el: HTMLElement, target?: Target) {
  const d = el.dataset;
  return target ? (d.reading ?? d.signal ?? d.mineTask ?? d.locateReading) === target.id : d.personalPending != null;
}
export function rememberList(root: HTMLElement | null, target?: Target, locating?: boolean): ListPlace | undefined {
  const pane = root?.querySelector<HTMLElement>('.wn-pop');
  if (!pane) return;
  const items = controls(pane, locating);
  const index = items.findIndex(el => matches(el, target));
  const item = items[index];
  return { target, locating, index, top: pane.scrollTop,
    offset: item && item.getBoundingClientRect().top - pane.getBoundingClientRect().top };
}

export function restoreList(pane: HTMLElement, place: ListPlace) {
  const items = controls(pane, place.locating);
  // A read item may no longer match an unread-only filter. Keep the
  // filter and focus a surviving neighbour, or its search box if empty.
  const item = items.find(el => matches(el, place.target)) ?? items[Math.min(place.index, items.length - 1)];
  pane.scrollTop = place.top;
  if (!item) return pane.querySelector<HTMLElement>('input[type=search]');
  const frame = pane.getBoundingClientRect();
  const top = pane.querySelector('.wn-record-bar')?.getBoundingClientRect().bottom ?? frame.top;
  const bounds = item.getBoundingClientRect();
  const preferred = place.offset != null ? frame.top + place.offset : bounds.top;
  const y = Math.max(top, Math.min(preferred, frame.bottom - bounds.height));
  pane.scrollTop += bounds.top - y;
  return item;
}

// A task visit unmounts the launching map row. Remember the requirement,
// not its old task count, and never focus a duplicate outside the viewport.
export function listOpener(root: HTMLElement | null, origin: HTMLElement | null, mineReq?: string) {
  if (!root) return;
  const data = origin?.dataset;
  const mine = mineReq ?? data?.mineMore;
  const req = mine ?? data?.rowNews ?? data?.rowDocs;
  if (!req) return origin?.isConnected ? origin : root;
  const id = CSS.escape(req);
  const triggers = mine ? ['mine-more', 'mine-req'] : [data?.rowNews ? 'row-news' : 'row-docs'];
  const tree = root.getRootNode() as Document | ShadowRoot;
  for (const name of [...triggers, 'requirement']) {
    for (const el of root.querySelectorAll<HTMLElement>('button[data-' + name + '="' + id + '"]')) {
      const box = el.getBoundingClientRect();
      if (el.contains(tree.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))) return el;
    }
  }
  return root.querySelector<HTMLElement>(mine ? '[data-mine-toggle]' : '.wn-updated') ?? root;
}
