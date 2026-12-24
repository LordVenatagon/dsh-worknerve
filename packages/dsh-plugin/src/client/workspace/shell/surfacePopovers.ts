// Pure builder for the workspace pop-over panes (index, layers, records,
// stages, tools, digest, filters, traces, mine, links, data, updates, help
// and search). The surface owns all state; this module only turns that state
// and its callbacks into elements, with no React hooks.
import { msg, term } from '../i18n/locale.ts';
import { control, icon, type UI } from './ui.ts';
import { day, md, kinds, keyOf, neighbors, type Filter, type Row, type Target, type View } from '../domain/data.ts';
import { dayIndex } from '../map/dayIndex.ts';
import { layerMenu, layerList } from '../layers/layerView.ts';
import { recordChoices } from '../map/track.ts';
import { stageChoices } from '../map/stageMarks.ts';
import { activityScope, headings, summaryList, summaryStrip } from '../map/overviewSummary.ts';
import { personalPanel } from '../map/personalPanel.ts';
import { calendarConnection } from '../domain/workCalendar.ts';
import { canCompare } from '../map/compare.ts';
import type { CameraDriver } from '../camera/camera.ts';
import type { createObservation } from '../session/observation.ts';
import type { createLanguagePicker } from './languagePicker.ts';
import type { createRecordWindow, RecordPosition } from '../session/recordWindow.ts';
import type { AtlasH } from '../../atlas/icons.ts';
import type { LanguageChoice } from '../i18n/locale.ts';
import type { ZoomAxis } from '../camera/viewport.ts';
import type { FactSet } from '../layers/layerModel.ts';
import type { Scope, Summary } from '../domain/signals.ts';
import type { Spotlight } from '../domain/attention.ts';
import type { PersonalWork } from '../domain/personal.ts';
import type { ScheduleHealth, WorkspaceCommand } from '../session/viewClient.ts';
import type { Menu, SourceStatus } from './sourceStatus.ts';

type Session = ReturnType<typeof createObservation>;
// The only session commands the panes may issue.
export type PopoverSession = Pick<Session, 'back' | 'reset' | 'returnToMap' | 'trace' | 'fit' | 'now' | 'zoomStep' | 'locateDay' | 'filter' | 'search'>;

export function markTerms(h: AtlasH, text: string, query: string) {
  const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!terms.length) return text;
  const escaped = terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return text.split(new RegExp('(' + escaped + ')', 'gi'))
    .map((part, i) => i % 2 ? h('mark', { key: i }, part) : part);
}

export interface PopoverContext {
  h: AtlasH;
  ui: UI;
  v: View;
  nav: CameraDriver;
  session: PopoverSession;
  language: string;
  menu: Menu;
  summary: Summary;
  // True while the Updates pane was opened from "My work" and can return to it.
  returnsToMine: boolean;
  close: () => void;
  toggle: (name: Menu, req?: string) => void;
  previous: () => void;
  activeFilter: [Filter, string, string] | undefined;
  filters: Array<[Filter, string, string]>;
  bundle: FactSet | null;
  recordGroup: { task: string; keys: string[] } | null;
  stageIds: string[];
  highlight: string[];
  scope: Scope;
  allActivity: Scope;
  focus?: Row;
  marks: Map<string, Spotlight>;
  scoped: boolean;
  axes: unknown;
  zoomOut: string;
  activeAxis: ZoomAxis;
  overview: boolean;
  toggleOverview: (open: boolean) => void;
  LanguagePicker: ReturnType<typeof createLanguagePicker>;
  choice: LanguageChoice;
  dark: boolean;
  switchTheme: () => void;
  row: CameraDriver['row'];
  mine?: PersonalWork;
  mineReq: string | undefined;
  setMineReq: (req: string | undefined) => void;
  visit: UI['visit'];
  status: SourceStatus;
  schedule?: ScheduleHealth;
  playing: boolean;
  playButton: () => unknown;
  motion: boolean;
  allowMotion: (on: boolean) => void;
  pendingAction: WorkspaceCommand | null;
  send: (action: Exclude<WorkspaceCommand, 'grant'>) => void;
  RecordWindow: ReturnType<typeof createRecordWindow>;
  range: RecordPosition;
  locateRecord: (t: Target) => void;
  query: string;
  filterText: (text: string) => void;
  cursor: number;
  setCursor: (cursor: number) => void;
  results: ReturnType<Session['search']>;
  pick?: ReturnType<Session['search']>[number];
  observing: boolean;
}

export function renderPopover(ctx: PopoverContext) {
  const { h, ui, v, nav, session, language, menu, summary, returnsToMine, close, toggle, previous, activeFilter,
    filters, bundle, recordGroup, stageIds, highlight, scope, allActivity, focus, marks, scoped, axes, zoomOut,
    activeAxis, overview, toggleOverview, LanguagePicker, choice, dark, switchTheme, row, mine, mineReq,
    setMineReq, visit, status, schedule, playing, playButton, motion, allowMotion, pendingAction, send,
    RecordWindow, range, locateRecord, query, filterText, cursor, setCursor, results, pick, observing } = ctx;
  const c = nav.c;
  const { syncing, waiting, clock, review, tasks, syncNote, sourceNote } = status;
  const mapTool = (glyph: string, label: string, caption: string, run: () => void, pressed?: boolean) =>
    h('button', { type: 'button', 'aria-label': label, 'aria-pressed': pressed,
      onClick: () => { close(); run(); } }, icon(h, glyph, 20), caption);
  if (!menu) return null;
  if (menu === 'index') return h('section', { role: 'dialog', 'aria-label': msg('需求索引'), 'data-pane': '',
    className: 'wn-pop pop-index' }, dayIndex(ui, close, activeFilter?.[1] ?? '', true));
  const title = { overlays: msg('图层'), layerItems: msg('图层内容'), records: msg('选择记录'), stages: msg('选择阶段'), tools: msg('地图工具'), digest: msg('完整汇总'), data: msg('合成数据'), help: msg('地图操作'), search: msg('查找业务对象'), updates: term(headings[summary.kind]),
    links: msg('关联需求'), layers: msg('观察范围'), traces: msg('沿关系探索'), mine: msg('我的工作') }[menu];
  return h('section', { role: 'dialog', 'aria-label': title, 'data-native': '', 'data-pane': '',
    className: 'wn-pop pop-' + menu },
    menu !== 'search' && h('div', { className: 'wn-pop-title' },
      menu === 'updates' && returnsToMine && control(h, 'chevron-left', msg('返回我的工作'), previous),
      (menu === 'updates' && activityScope(ui, summary)) || h('b', null, title), control(h, 'close', msg('关闭'), close)),
    menu === 'overlays' && layerMenu(ui),
    menu === 'layerItems' && bundle && layerList(ui, bundle),
    menu === 'records' && recordGroup && recordChoices(ui, recordGroup, close),
    menu === 'stages' && stageChoices(ui, stageIds, close),
    menu === 'digest' && summaryStrip(ui, scope, highlight, focus),
    menu === 'digest' && focus && marks.get(focus.r.id) && h('div', { className: 'wn-menu' },
      h('button', { type: 'button', onClick: () => { const mark = marks.get(focus.r.id); if (mark) ui.read(mark); } },
        icon(h, 'bookmark'), marks.get(focus.r.id)?.label, icon(h, 'chevron-right', 14))),
    menu === 'tools' && h('div', { className: 'wn-menu wn-phone-menu' },
      scoped && h('button', { type: 'button', onClick: () => { close(); session.returnToMap(); } }, icon(h, 'map'), msg('返回总览')),
      h('button', { type: 'button', onClick: () => toggle('index') }, icon(h, 'expand'), msg('需求索引'), h('b', null, nav.visible.length)),
      h('button', { type: 'button', onClick: () => toggle('layers') }, icon(h, 'layers'), msg('观察范围'), h('b', null, activeFilter?.[1])),
      axes, h('div', { className: 'wn-tool-row' },
        mapTool('minus', zoomOut, zoomOut, () => session.zoomStep(1 / 1.5, activeAxis)),
        mapTool('plus', msg('拉近'), msg('拉近'), () => session.zoomStep(1.5, activeAxis)),
        mapTool('fit', msg('查看全部范围'), msg('看全图'), () => session.fit()),
        mapTool('map', msg('全景导航'), msg('小地图'), () => toggleOverview(!overview), overview)),
      h(LanguagePicker, { choice, inline: true }),
      h('button', { type: 'button', onClick: () => toggle('digest') }, icon(h, 'flag'), msg('完整汇总')),
      h('button', { type: 'button', onClick: () => {
        if (c.trace) { close(); session.trace(null); } else toggle('traces');
      } }, icon(h, 'branch'), c.trace ? msg('退出关系追踪') : msg('追踪关系')),
      h('button', { type: 'button', onClick: () => { close(); session.reset(); } }, icon(h, 'today'), msg('回到今天')),
      h('button', { type: 'button', 'data-now': '', onClick: () => { close(); session.now(); } }, icon(h, 'today'), msg('定位现在'), h('b', null, nav.clock.time)),
      h('button', { type: 'button', onClick: () => { close(); session.locateDay(day(v.today)); } }, icon(h, 'today'), (language === 'en' ? 'View reference day ' : '定位' + v.todayLabel + ' ') + md(v.today)),
      h('button', { type: 'button', onClick: switchTheme }, icon(h, dark ? 'sun' : 'moon'), dark ? msg('浅色模式') : msg('深色模式')),
      h('button', { type: 'button', onClick: () => toggle('help') }, icon(h, 'help'), msg('地图操作'))),
    menu === 'layers' && h('div', { className: 'wn-menu' },
      filters.map(([filter, label, glyph]) => h('button', { type: 'button', key: filter, 'data-filter': filter,
        'aria-pressed': c.filter === filter, onClick: () => { close(); session.filter(filter); } }, icon(h, glyph),
        label, h('b', null, v.filtered(filter).length))),
      h('h3', null, msg('定位需求')), nav.visible.map(({ row: o }) => h('button', { type: 'button', key: o.r.id,
        onClick: () => visit({ kind: 'requirement', id: o.r.id }) }, o.r.id, ' ', o.r.title))),
    menu === 'traces' && h('div', { className: 'wn-menu' },
      h('h3', null, msg('人员参与和任务归属')),
      [...v.people.values()].map(p => h('button', { type: 'button', key: p.id, 'data-person': p.id,
        onClick: () => ui.trace('person', p.id) }, icon(h, 'person'), p.name, h('small', null, p.title))),
      h('h3', null, msg('系统和上下游')),
      [...v.systems.values()].map(s => h('button', { type: 'button', key: s.id, 'data-system': s.id,
        onClick: () => ui.trace('system', s.id) }, icon(h, 'system'), s.name))),
    menu === 'mine' && personalPanel(ui, mineReq, () => setMineReq(undefined),
      () => { close(); session.reset(); }),
    menu === 'links' && row && h('div', { className: 'wn-menu' },
      h('h3', null, row.r.id + ' · ' + row.r.title),
      neighbors(v, row).map(({ row: o, links }) => h('button', { type: 'button', key: o.r.id, 'data-mp-neighbor': o.r.id,
        onClick: () => visit({ kind: 'requirement', id: o.r.id }) },
        h('span', null, o.r.id, ' ', o.r.title, h('small', null, links.join(' / '))), icon(h, 'chevron-right')))),
    menu === 'data' && h('div', { className: 'wn-info wn-connection' },
      h('strong', null, schedule || tasks ? msg('独立合成源 · 工作区版本 ') : msg('演示数据 · 版本 '), schedule || tasks ? v.snapshot.version : v.snapshot.sourceRevision),
      clock && h('div', null, clock === 'trial' ? msg('模拟评估日 ') : msg('业务日 '), v.today),
      h('time', { dateTime: v.snapshot.observedAt }, tasks ? msg('需求观察于 ') : clock && msg('来源观察于 '), v.time(v.snapshot.observedAt), ' ', v.displayZone),
      h('p', null, syncing ? syncNote : sourceNote || [
        msg('下一次更新包含交付改期、设计修订与任务完成。'), msg('下一次更新将收到回执映射修复记录，测试仍待复测。'),
        msg('下一次更新将收到同一目标的复测结果。'), msg('演练结束，各来源、目标、环境和版本的结论均已保留。')
      ][v.snapshot.sourceRevision - 1]),
      tasks?.map((s, i) => {
        const unit = i ? 'meadow' : 'harbour';
        const offline = s.state === 'unavailable';
        const condition = { observed: msg('已读取'), missing: msg('任务暂缺'), withdrawn: msg('归属已撤回'), unknown: msg('尚无记录') }[s.coverage];
        return h('div', { className: 'wn-source-actions', key: s.source },
          h('div', { style: { width: '100%' } }, h('strong', null, s.source), ' · ',
            offline && msg('断连，当前待核 · '), offline && s.revision && msg('上次确认'),
            s.revision && (language === 'en' ? 'v' + s.revision : '第 ' + s.revision + ' 版'),
            (!offline || s.coverage !== 'observed') && (s.revision ? ' · ' + condition : condition)),
          h('button', { type: 'button', className: 'wn-primary', disabled: waiting || offline,
            onClick: () => send(`task-${unit}-publish`) }, msg('更新') + s.source),
          h('button', { type: 'button', disabled: waiting,
            onClick: () => send(`task-${unit}-${offline ? 'reconnect' : 'disconnect'}`) },
          (offline ? msg('恢复') : msg('断开')) + s.source));
      }),
      review?.reportReceipt && !review.reported && (review.phase === 'available' || review.phase === 'pending') &&
        h('div', { className: 'wn-source-actions' },
          h('button', { type: 'button', className: 'wn-primary', disabled: waiting,
            onClick: () => send('report-schedule') }, msg('报告交付日与验收日混淆'))),
      !schedule && h('div', { className: 'wn-source-actions' },
        h('button', { type: 'button', className: 'wn-primary', id: 'mp-next-btn',
          disabled: waiting || (tasks ? tasks.every(s => s.state === 'unavailable') : v.snapshot.sourceRevision >= 4),
          onClick: () => { send('next'); close(); } }, tasks ? msg('更新已连接的任务来源') : v.snapshot.sourceRevision >= 4 ? msg('已是最新版本') : msg('模拟来源更新')),
        v.snapshot.sourceRevision < 4 && playButton()),
      calendarConnection(ui, scope, waiting, () => send('calendar-next')),
      h('button', { type: 'button', className: 'wn-motion-setting', 'aria-pressed': motion,
        'aria-label': motion ? msg('关闭动态提醒动效') : msg('开启动态提醒动效'), onClick: () => allowMotion(!motion) },
        msg('动态提醒动效'), h('span', null, motion ? msg('已开启') : msg('已关闭'))),
      h('button', { type: 'button', className: 'wn-danger', id: 'mp-revoke-btn', disabled: pendingAction === 'revoke',
        onClick: () => send('revoke') }, icon(h, 'lock'), msg('撤销合成授权'))),
    menu === 'updates' && summaryList(ui, summary, allActivity, visit, close, RecordWindow, range, locateRecord),
    menu === 'help' && h('div', { className: 'wn-info' },
      h('p', null, msg('点“图层”叠加任务、交付物和记录。停在阶段上可预览，继续放大时有空间的地方才会显示明细。')),
      h('p', null, msg('点需求名看完整进度，点时间条看整个阶段。条长代表时长，重叠的阶段分行显示。4/6 表示当前是第 4 个阶段，共 6 个。指向日期可对照当天的阶段，指向条带可核对计划、实际执行或任务覆盖。')),
      h('p', null, clock ? msg('倒计时随业务日更新。改期和证据仍按来源记录的时间展示。') : msg('观察日取自合成来源的最近快照。'), msg('斜纹表示任务覆盖。条带上沿的折角或独立的左括号表示已知开始、结束未知。下沿的短刻度和独立圆点以实心表示实际日期、空心表示计划日期。与区间末日相同的日期在指向或聚焦时显示。点日期旁的数字展开同日阶段。')),
      mine && h('p', null, msg('“我的工作”列出分配给你的未完成任务，包括尚未排期的任务。在宽屏总览切换到“任务与资料”，可沿时间查看任务、文档和改期依据。')),
      h('p', null, msg('地图依据当前任务、直接依赖、交付物和已发生的证据标出关注点。同一任务的 Agent 引用可帮助筛选。点标记看依据，材料不足时不猜测。')),
      h('p', null, msg('滚动或拖动浏览，Shift + 滚轮横移。点需求、阶段或事件直接进入，Esc 按来路返回。')),
      h('p', null, msg('Ctrl + 滚轮或双指捏合联动缩放。日期栏滚轮、[ / ] 键只调时间，Alt + 滚轮只调行密度。+ / − 使用所选缩放方式。0 查看全图，Home 回到今天。')),
      h('p', null, msg('按住 Ctrl 向下滚一次，沿来路返回一层。点“返回总览”可直接回到出发位置。用日期栏滚轮微调时间，用 − 或双指捏拢逐步拉远。点阶段序号切换阶段。')),
      h('p', null, msg('独立进入后，横向拖到阶段边界再继续长滑，松开时切换相邻阶段。反向拉回可取消。也可以点阶段名、按 Shift + 左右键或 Shift + 滚轮切换。')),
      h('p', null, msg('点某轮测试选中记录，再点一次查看来源。上方按实际时间间隔排列，下方按发生顺序阅读。可以沿依赖或影响进入关联任务。橙色圆点标记改期时间，空心圆标记过去的交付计划。')),
      h('p', null, msg('搜索时按 Ctrl + Enter，或在选中记录和详情里点“加入观察”，可把不同需求、不同层级的对象放到下方同一时间坐标上对照。观察不改变归属、任务分配或业务关系；点原对象可查看详情，随时可移出或清空。Home 或“回到我的工作”只调整视角，不会清空临时观察；要结束请点“清空”或各行的 ×。')),
      h('p', null, msg('按 Ctrl K 查找对象。点击人员、改期或交付物查看详情。今天和时刻按设备本地时间（'), v.displayZone, msg('）显示，计划日期和业务判断沿用来源（'), v.snapshot.businessTimeZone, msg('）。休、班优先显示项目日历安排。点日期可查看来源和中国大陆放假调休安排。'))),
    menu === 'search' && h('div', { className: 'wn-finder' },
      h('div', { className: 'wn-input' }, icon(h, 'search', 22),
        h('input', { type: 'text', role: 'combobox', placeholder: msg('输入名称、编号或人员'), 'aria-label': msg('搜索业务对象'),
          value: query, onChange: (e: { target: HTMLInputElement }) => { filterText(e.target.value); setCursor(0); },
          'aria-expanded': true, 'aria-controls': 'wn-results', 'aria-activedescendant': results[cursor] ? 'wn-' + cursor : undefined }),
        control(h, 'close', msg('关闭'), close)),
      h('div', { role: 'listbox', id: 'wn-results', className: 'wn-results' }, results.slice(0, Math.max(35, cursor + 4)).map((item, i) =>
        h('button', { type: 'button', key: keyOf(item), role: 'option', id: 'wn-' + i, 'aria-selected': cursor === i,
          onClick: () => visit(item) }, icon(h, item.kind, 20),
        h('span', null, h('strong', null, item.title), h('small', null, item.subtitle),
          item.snippet && h('small', { className: 'wn-result-snippet' }, markTerms(h, item.snippet, query))),
        h('small', null, term(kinds[item.kind])))),
      !results.length && h('p', null, msg('没有找到匹配的内容'))),
      pick && canCompare(pick.kind) && h('button', { type: 'button', className: 'wn-search-compare',
        'aria-pressed': !!observing, 'data-search-compare': keyOf(pick), 'aria-keyshortcuts': 'Control+Enter Meta+Enter',
        title: pick.title, onClick: () => ui.toggleCompare(pick) },
        icon(h, 'layers', 16), h('span', null, pick.title), h('b', null, observing ? msg('移出观察') : msg('加入观察')), h('kbd', null, 'Ctrl ↵'))));
}
