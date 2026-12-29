import { msg } from '../i18n/locale.ts';
import type { LocatedTarget } from '../session/scene.ts';
import type { Summary } from '../domain/signals.ts';
import type { Spotlight } from '../domain/attention.ts';
import type { LayerPresetId, LayerSelection, LayerView, FactSet } from '../layers/layerModel.ts';
import type { AtlasH } from '../../atlas/icons.ts';
import { renderIcon } from '../icons/index.ts';
import { type CameraDriver } from '../camera/camera.ts';
import { type Target, type View } from '../domain/data.ts';
import type { AttentionField, AttentionMode, GravityFactor, RowBand } from '../domain/attentionField.ts';
import type { AppliedCanvasArrangement } from '../domain/arrangement.ts';
import type { MineItem, PersonalWork, WorkList, WorkScope } from '../domain/personal.ts';

export function icon(h: AtlasH, name: string, size = 16) {
  return renderIcon(h, name, size);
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
  attention?: AttentionField;
  rowGeom?: ReadonlyMap<string, RowBand>;
  gravityMenuOpen?: boolean;
  openGravity?: () => void;
  openDigest?: () => void;
  setAttentionMode?: (mode: AttentionMode) => void;
  toggleGravityFactor?: (factor: GravityFactor) => void;
  pinnedFocusReq?: string;
  toggleFocusPin?: (reqId: string) => void;
  dockedReader?: boolean;
  toggleDockedReader?: () => void;
  arrangement?: AppliedCanvasArrangement;
};
// Use the same scoped, observed time for the action and the final pin.
export function timeButton(ui: UI, target: LocatedTarget, label: string, text: 'full' | 'short' | 'stamp' = 'full') {
  const location = ui.nav.locationOf(target);
  if (!location || location.when == null || !Number.isFinite(location.when)) return null;
  const when = location.when;
  const stamp = text === 'stamp' ? ui.v.time(location.at) : undefined;
  return ui.h('button', { type: 'button', className: stamp ? 'wn-time-link' : 'wn-locate',
    'aria-label': stamp ? label + ' ' + stamp : label,
    'data-reader-action': target.anchor ?? 'actual', 'data-tip': location.hint,
    onClick: () => ui.locateTime({ ...target, req: location.req }, when) },
    stamp ?? (text === 'short' ? msg('定位') : label), icon(ui.h, 'today', 16));
}
export function avatar(ui: UI, id: string) {
  const name = ui.v.name(id);
  return ui.h('span', { className: 'wn-face', key: id, 'data-tip': name, 'aria-label': name,
    'data-ink': name.charCodeAt(0) % 5 }, name.slice(0, 1));
}
export function control(h: AtlasH, name: string, label: string, click: () => void, extra = {}) {
  return h('button', { type: 'button', 'aria-label': label, 'data-tip': label, className: 'wn-ctl', onClick: click, ...extra },
    icon(h, name, 18));
}
export const xy = (x: number, y: number) => `translate(${x}px,${y}px)`;
export const at = (x: number, y: number) => ({ transform: xy(x, y) + ' translate(-50%,-50%)' });
