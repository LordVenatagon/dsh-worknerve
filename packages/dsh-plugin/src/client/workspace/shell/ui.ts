import { msg } from '../i18n/locale.ts';
import type { LocatedTarget } from '../session/scene.ts';
import type { Summary } from '../domain/signals.ts';
import type { Spotlight } from '../domain/attention.ts';
import type { LayerPresetId, LayerSelection, LayerView, FactSet } from '../layers/layerModel.ts';
import { atlasIcon, type AtlasH } from '../../atlas/icons.ts';
import { type CameraDriver } from '../camera/camera.ts';
import { type Target, type View } from '../domain/data.ts';
import type { MineItem, PersonalWork, WorkList, WorkScope } from '../domain/personal.ts';

const strokes: Record<string, string> = {
  complete: 'M4 10l4 4 8-9',
  options: 'M2.5 6H6m4 0h7.5M2.5 14H10m4 0h3.5M6 6a2 2 0 1 0 4 0 2 2 0 0 0-4 0m4 8a2 2 0 1 0 4 0 2 2 0 0 0-4 0',
  play: 'M5 3.5 16 10 5 16.5Z',
  pause: 'M7 4v12m6-12v12',
  bookmark: 'M4.5 3.5Q4.5 2 6 2h8q1.5 0 1.5 1.5V18L10 14l-5.5 4Z',
  collapse: 'M2 3h16v14H2zM8 3v14m5-10-2.5 3 2.5 3',
  expand: 'M2 3h16v14H2zM8 3v14m4-10 2.5 3-2.5 3',
  map: 'M2 5l5-2 6 2 5-2v12l-5 2-6-2-5 2zM7 3v12m6-10v12',
  arrow: 'M3 10h14m-5-5 5 5-5 5',
  alert: 'M9 3.5q1-1.7 2 0L18.1 16q.5 1-1 1H2.9q-1.5 0-1-1ZM10 7.5v4m0 2.5v.2',
  change: 'M3 7h14m-4-4 4 4-4 4M17 14H3l4-4m-4 4 4 4',
  route: 'M5 5h8a3 3 0 0 1 0 6H7a3 3 0 0 0 0 6h8M3 5a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  link: 'M8 5l1-1a4.3 4.3 0 0 1 6.2 6.2l-2 2M12 15l-1 1a4.3 4.3 0 0 1-6.2-6.2l2-2M7 13l6-6',
  branch: 'M5 3.5a2 2 0 1 0 .01 0M15 3.5a2 2 0 1 0 .01 0M5 13.5a2 2 0 1 0 .01 0M5 7.5v6M15 7.5c0 6-10 1-10 6',
  person: 'M6 6.5a4 4 0 1 0 8 0 4 4 0 1 0-8 0M3 17c.5-6.5 13.5-6.5 14 0',
  system: 'M2.5 3.5h15v10h-15zM10 13.5v3M6.5 17h7',
  document: 'M4 2.5h8l4 4v11H4zM11 3v4h4m-8 3h6m-6 3.5h4',
  evidence: 'M10 2.5 17 5v5q-.3 5-7 8-6.7-3-7-8V5zM7 10l2 2 4-4',
  activity: 'M1.5 10H6l2-6 4 12 2-6h4.5',
  task: 'M16.5 10v6.5h-13v-13H12m-5 5 3 3 7.5-8',
  event: 'M2 14h4l3-8 3.5 8h5M12 5h5m-2.5-2.5v5',
  phase: 'M1.5 10H6m8 0h4.5M6 10a4 4 0 1 0 8 0 4 4 0 1 0-8 0',
  agent: 'M3 6h14v10H3zM10 6V2m-3 8v2m6-2v2M1 9v4m18-4v4',
  requirement: 'M3 3h14v14H3zM6 7h8M6 10h4M6 13h6',
  help: 'M2 10a8 8 0 1 0 16 0 8 8 0 1 0-16 0M7.5 7.5C7.5 4 13 4 13 7.5c0 2-3 1.8-3 4.1m0 2.4v.3',
  menu: 'M4 5h12M4 10h12M4 15h12'
};
export function icon(h: AtlasH, name: string, size = 16) {
  if (!strokes[name]) return atlasIcon(h, name, size);
  return h('svg', { width: size, height: size, viewBox: '0 0 20 20', fill: 'none',
    stroke: 'currentColor', strokeWidth: 1.55, strokeLinecap: 'round', strokeLinejoin: 'round',
    'aria-hidden': true }, h('path', { d: strokes[name] }));
}
export type UI = {
  native?: { Inspector: (props: { target: import('@worknerve/contracts/nextgen').BusinessTarget }) => unknown };
  syncNote?: string;
  nextTestSample?: { pending: boolean; advance(): void };
  h: AtlasH;
  v: View;
  nav: CameraDriver;
  dayCursor?: number;
  records: boolean;
  layers: LayerView & {
    choosing: boolean;
    choose(): void;
    select(enabled: LayerSelection): void;
    applyPreset?(id: LayerPresetId): void;
    inspect(set: FactSet): void;
    visit(target: Target): void;
  };
  toggleRecords: () => void;
  chooseStage: (keys: string[]) => void;
  chooseRecord: (task: string, keys: string[]) => void;
  open: (target: Target) => void;
  visit: (target: Target & { phase?: string; task?: string; snippet?: string }) => void;
  followEvent: (taskId: string, eventId: string) => void;
  current: (reqId: string) => void;
  back: () => void;
  returnToPhase: () => void;
  locateDay: (dayNumber: number) => void;
  locateTime: (target: LocatedTarget, when: number) => void;
  trace: (kind: 'person' | 'system', id: string) => void;
  live: Set<string>;
  unread: ReadonlySet<string>;
  summary: (selection: Summary) => void;
  pinned?: ReadonlyMap<string, Target>;
  marks: Map<string, Spotlight>;
  compare: Target[];
  toggleCompare: (target: Target) => void;
  clearCompare: () => void;
  /** Advice hidden only in this tab's observation; source status is unchanged. */
  acknowledged?: ReadonlySet<string>;
  toggleAcknowledged: (id: string) => void;
  mine?: PersonalWork;
  work?: WorkList;
  workScope?: WorkScope;
  setWorkScope?: (scope?: WorkScope) => void;
  goTask: (item: MineItem) => void;
  showMine: (req: string) => void;
  read: (mark: Spotlight) => void;
  fix: (req: string, target?: Target) => void;
  hot: string | null;
  hover: (id: string | null) => void;
};
// Use the same scoped, observed time for the action and the final pin.
export function timeButton(ui: UI, target: LocatedTarget, label: string, text: 'full' | 'short' | 'stamp' = 'full') {
  const location = ui.nav.locationOf(target);
  if (!location || location.when == null || !Number.isFinite(location.when)) return null;
  const when = location.when;
  const stamp = text === 'stamp' ? ui.v.time(location.at) : undefined;
  return ui.h('button', { type: 'button', className: stamp ? 'wn-time-link' : 'wn-locate',
    'aria-label': stamp ? label + ' ' + stamp : label,
    'data-reader-action': target.anchor ?? 'actual', title: location.hint,
    onClick: () => ui.locateTime({ ...target, req: location.req }, when) },
    stamp ?? (text === 'short' ? msg('定位') : label), icon(ui.h, 'today', 16));
}
export function avatar(ui: UI, id: string) {
  const name = ui.v.name(id);
  return ui.h('span', { className: 'wn-face', key: id, title: name, 'aria-label': name,
    'data-ink': name.charCodeAt(0) % 5 }, name.slice(0, 1));
}
export function control(h: AtlasH, name: string, label: string, click: () => void, extra = {}) {
  return h('button', { type: 'button', 'aria-label': label, title: label, className: 'wn-ctl', onClick: click, ...extra },
    icon(h, name, 18));
}
export const xy = (x: number, y: number) => `translate(${x}px,${y}px)`;
export const at = (x: number, y: number) => ({ transform: xy(x, y) + ' translate(-50%,-50%)' });
