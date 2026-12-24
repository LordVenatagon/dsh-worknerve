import { msg, term } from '../i18n/locale.ts';
import type {
  BindingAction, BindingLabel, BindingPage, BusinessTarget, NativeActivity, NativeAddress
} from '@worknerve/contracts/nextgen';
import type { WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import { icon } from '../shell/ui.ts';

type Choice = NativeAddress & { title: string };
type Preview = { operation: BindingAction | 'discard'; ticket: string; target?: BindingLabel };
type BindingReply = { ok: boolean; page?: BindingPage; ticket?: string; receipt?: object };
type BindableTargetItem = {
  kind: 'requirement' | 'phase' | 'task';
  id: string;
  requirementId: string;
  title: string;
  state: string;
  subtitle: string;
};
export type NativeUI = ReturnType<typeof createNativeUI>;

const key = (a: NativeAddress) => JSON.stringify([a.workspaceId, a.sessionId]);
const short = (id: string) => id.replace(/^session-/, '').slice(0, 8);
const plain = (t: BusinessTarget): BusinessTarget => ({ kind: t.kind, id: t.id, requirementId: t.requirementId });
const same = (t: BusinessTarget, other: BusinessTarget) => t.kind === other.kind && t.id === other.id && t.requirementId === other.requirementId;
const names = { focus: '设为主目标', attach: '只关联', clear: '取消主目标', detach: '解除关联', discard: '解除不可用关联' };
const display = (label: BindingLabel) => label.reference ? label.reference.source + ' · ' + label.reference.number
  + (label.reference.revision ? msg(' · 第 ') + label.reference.revision + msg(' 版') : '')
  + (label.reference.stale ? msg(' · 来源断连，当前待核') : '') : label.id;
const states = { running: '进行中', completed: '已完成', failed: '失败', cancelled: '已取消', unknown: '结果未知' };
const base = '/__worknerve_next';

export function createNativeUI(React: WorkbenchReact, ctx: any) {
  const h = React.createElement;
  const sessions = ctx.sessions.list, spaces = ctx.workspaces.list;
  const exit = () => ctx.layout.selectPanel(null);
  let locate: (BusinessTarget & { from: string }) | undefined;
  function choice(): Choice | undefined {
    const active = Object.values(sessions.getSnapshot().byId).filter((s: any) => s.retainedBy?.mainView > 0) as { id: string }[];
    const list = spaces.getSnapshot();
    if (active.length !== 1 || list.phase !== 'ready') return;
    const sessionId = active[0].id;
    const matches = list.items.filter((w: any) => w.sessionIds.includes(sessionId));
    if (matches.length !== 1 || list.archivedSessionIds.includes(sessionId)) return;
    return { workspaceId: matches[0].workspaceId, title: matches[0].title, sessionId };
  }
  const current = () => { const a = choice(); return a ? key(a) : ''; };
  const subscribe = (listener: () => void) => {
    const a = sessions.subscribe(listener), b = spaces.subscribe(listener);
    return () => { a(); b(); };
  };
  const button = (label: string, click: () => void, attrs = {}) =>
    h('button', { type: 'button', onClick: click, ...attrs }, label);

  function activities(items: readonly NativeActivity[]) {
    return items.map(a => h('small', { key: a.start, 'data-native-turn': a.turn },
      msg('第 ') + a.turn + msg(' 轮 · ') + term(states[a.state]) + (a.observation === 'unknown' ? msg(' · 观测不完整') : '') +
      (a.readVersion ? msg(' · 已读版本 ') + a.readVersion : msg(' · 未确认读取'))));
  }

  function Links({ address, target }: { address: Choice; target?: BusinessTarget }) {
    const [page, show] = React.useState<BindingPage | null>(null);
    const [preview, propose] = React.useState<Preview | null>(null);
    const [note, say] = React.useState('');
    const [retry, refresh] = React.useState(0);
    const [busy, setBusy] = React.useState(false);
    const [bindables, setBindables] = React.useState<BindableTargetItem[]>([]);
    const [pickerOpen, setPickerOpen] = React.useState(false);
    const [pickerQuery, setPickerQuery] = React.useState('');
    const [ctxOpen, setCtxOpen] = React.useState(false);
    const [ctxPreview, setCtxPreview] = React.useState<{ loading: boolean; bound: boolean; text: string }>({ loading: false, bound: false, text: '' });
    const lifecycle = React.useRef(0);
    const selected = key(address);
    const request = async (body: object, signal?: AbortSignal): Promise<BindingReply> => {
      if (selected !== current()) throw Error();
      const res = await fetch(base + '/control', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Control': '1' },
        cache: 'no-store', signal, body: JSON.stringify({ action: 'bindings', sessionId: address.sessionId,
          workspaceId: address.workspaceId, ...body }) });
      if (!res.ok) throw Error();
      const reply = await res.json();
      if (!reply?.ok || selected !== current()) throw Error();
      return reply;
    };
    const failed = () => { show(null); propose(null); setBusy(false); say(msg('会话、授权或业务版本已变化，请重新核对。')); };
    React.useEffect(() => {
      const source = new EventSource(base + '/events?bindings=1');
      let controller: AbortController | undefined;
      const close = () => { lifecycle.current++; controller?.abort(); source.close(); };
      const read = async () => {
        const attempt = ++lifecycle.current;
        controller?.abort();
        controller = new AbortController();
        try {
          const result = await request({ mode: 'list', target }, controller.signal);
          if (!result.page) throw Error();
          if (attempt === lifecycle.current) { propose(null); setBusy(false); show(result.page); say(''); }
        } catch { if (attempt === lifecycle.current) failed(); }
      };
      const reset = () => { close(); failed(); };
      source.addEventListener('changed', read);
      source.addEventListener('closed', reset);
      source.onerror = reset;
      return close;
    }, [retry]);

    React.useEffect(() => {
      if (target) return;
      const controller = new AbortController();
      void fetch(base + '/bindable-targets', { cache: 'no-store', signal: controller.signal })
        .then(r => r.ok ? r.json() : undefined)
        .then(r => { if (r?.status === 'ok' && Array.isArray(r.targets)) setBindables(r.targets); })
        .catch(() => {});
      return () => controller.abort();
    }, [target, retry, page?.version]);

    React.useEffect(() => {
      if (!ctxOpen || target) return;
      const controller = new AbortController();
      setCtxPreview(prev => ({ ...prev, loading: true }));
      void fetch(base + '/context-preview?sessionId=' + encodeURIComponent(address.sessionId), {
        cache: 'no-store',
        signal: controller.signal
      })
        .then(r => r.ok ? r.json() : undefined)
        .then(r => {
          if (r?.status === 'ok') setCtxPreview({ loading: false, bound: Boolean(r.bound), text: String(r.text ?? '') });
          else setCtxPreview({ loading: false, bound: false, text: '' });
        })
        .catch(() => setCtxPreview({ loading: false, bound: false, text: '' }));
      return () => controller.abort();
    }, [ctxOpen, target, address.sessionId, page?.version, page?.revision]);

    async function update(operation: Preview['operation'], business?: BindingLabel, ticket?: string) {
      if (!page || busy || current() !== selected) return;
      const attempt = ++lifecycle.current;
      setBusy(true);
      try {
        const { revision, generation, version } = page;
        const result = await request(ticket ? { mode: 'confirm', ticket } :
          { mode: 'prepare', operation, ...(business && { target: plain(business) }), revision, generation, version });
        if (attempt !== lifecycle.current) return;
        if (result.ticket) propose({ ticket: result.ticket, target: business, operation });
        else if (result.receipt) { show(null); propose(null); refresh(n => n + 1); }
        else throw Error();
      } catch { if (attempt === lifecycle.current) failed(); }
      finally { if (attempt === lifecycle.current) setBusy(false); }
    }

    async function navigate(destination: BusinessTarget | NativeAddress) {
      if (!page || busy || selected !== current()) return;
      const signal = ctx.layout.beginNavigation();
      const attempt = ++lifecycle.current;
      setBusy(true);
      try {
        // Revalidate the exact edge at the last async boundary. A newer DSH
        // navigation, unmount or changed binding always wins the race.
        const fresh = (await request({ mode: 'list', target }, signal)).page;
        if (signal.aborted || attempt !== lifecycle.current) return;
        if (!fresh || fresh.version !== page.version || fresh.generation !== page.generation ||
            fresh.revision !== page.revision || current() !== selected) return failed();
        if ('sessionId' in destination) {
          if (!fresh.related.some(s => key(s) === key(destination))) return failed();
          if (key(destination) === selected) return exit();
          ctx.uiWorkspace.openSession(destination.sessionId);
          // DSH's openSession returns void. Check the actual main selection
          // without retrying a superseded action or creating a conversation.
          if (current() !== key(destination) || ctx.layout.panelInfo.getSnapshot().activePanelId !== null) failed();
        } else {
          if (!fresh.links.some(link => same(link, destination))) return failed();
          locate = { ...plain(destination), from: selected };
          ctx.layout.selectPanel('worknerve');
        }
      } catch { if (!signal.aborted && attempt === lifecycle.current) failed(); }
      finally { if (attempt === lifecycle.current) setBusy(false); }
    }
    const primary = page?.links.find(link => link.primary);
    const commands = (item: BindingLabel) => {
      const active = page?.links.find(link => same(link, item));
      if (!active && page?.additionLimit === 'full')
        return h('p', null, msg('已关联 16 项。请回到会话，在「业务关联」中解除一项后再添加。'));
      if (!active && page?.additionLimit === 'release')
        return h('div', null,
          h('p', null, msg('添加前请先确认释放名额。'), page.links.length
            ? msg('如需保留暂时缺席的关联，可回到会话，在「业务关联」中解除一项可见关联。')
            : msg('如需保留暂时缺席的关联，请等目标恢复后再处理。')),
          h('div', { className: 'wn-link-actions' },
            button(names.discard, () => void update('discard'), { disabled: busy })));
      const operation = (op: BindingAction, label: string = term(names[op])) => button(label, () => void update(op, item), {
        disabled: busy, 'data-binding-action': op, 'data-business-id': item.id
      });
      return h('div', { className: 'wn-link-actions' },
        active?.primary ? operation('clear') : operation('focus', active ? names.focus : msg('关联并设为主目标')),
        active ? operation('detach') : operation('attach'));
    };
    const confirm = preview && h('div', { className: 'wn-link-confirm', role: 'group', 'aria-label': msg('确认业务关联') },
      h('strong', null, term(names[preview.operation]) + (preview.target ? ' · ' + display(preview.target) + ' ' + preview.target.title : '')),
      h('p', null, ({
        attach: msg('只保留往返入口，不改变之后的工作范围。'),
        focus: (primary ? msg('替换 ') + display(primary) + '。' : '') + msg('从下一轮开始读取该目标的业务摘要。已发出的摘要会留在本地会话记录。'),
        discard: msg('只解除本会话中当前无法核实的关联，释放名额。暂时缺席的目标恢复后也需重新关联。保留可用关联和会话历史。'),
        clear: msg('保留关联，之后的对话不再默认读取业务摘要。'),
        detach: msg('停止从这项关联读取摘要，移除往返入口。已交付的会话记录会保留。')
      })[preview.operation]),
      h('div', { className: 'wn-link-actions' },
        button(msg('确认') + term(names[preview.operation]), () => void update(preview.operation, preview.target, preview.ticket),
          { 'data-confirm-binding': '', disabled: busy }), button(msg('取消'), () => propose(null), { disabled: busy })));
    return h('div', { className: 'wn-link-body' },
      h('div', { className: 'wn-link-caption' }, address.title + msg(' · 会话 ') + short(address.sessionId),
        target && button(msg('回到会话'), exit)),
      note ? h('p', { role: 'status' }, note, button(msg('重新核对'), () => { say(''); refresh(n => n + 1); })) :
      !page ? h('p', { role: 'status' }, msg('正在核对会话…')) : confirm ?? [
        h('p', { key: 'scope' }, primary ? msg('下一轮主目标 · ') + display(primary) + ' ' + primary.title : msg('尚未选择主目标。')),
        page.taskSources?.some(s => s.coverage === 'missing') && h('p', { key: 'missing' },
          msg('有来源本次未返回任务。暂缺任务暂停使用，原归属恢复后可再次查看。')),
        page.taskSources?.some(s => s.coverage === 'withdrawn') && h('p', { key: 'withdrawn' },
          msg('来源已撤回任务归属。原关联不再提供业务摘要。')),
        target && page.target ? h('div', { key: 'target' },
          commands(page.target),
          page.related.map(s => h('div', { className: 'wn-link-item', key: s.sessionId },
            button(msg('打开会话 ') + short(s.sessionId) + (s.primary ? msg(' · 主目标') : ''), () => void navigate(s), { 'data-related-session': '' }),
            ...activities(s.activities)))) :
        page.links.length ? page.links.map(link => h('div', { className: 'wn-link-item', key: JSON.stringify(plain(link)) },
          button(display(link) + '　' + link.title, () => void navigate(link), { 'data-open-business': link.id }),
          ...activities(link.activities), commands(link))) :
        h('p', { key: 'hint' }, msg('从需求、阶段或任务详情选择「关联会话」，或直接在下方搜索绑定。')),
        !target && primary && h('div', { key: 'auto-ctx', className: 'wn-auto-ctx' },
          h('div', { className: 'wn-auto-ctx-head' },
            h('span', { className: 'wn-auto-ctx-badge' }, msg('✓ 自动上下文注入已启用')),
            button(ctxOpen ? msg('收起上下文预览') : msg('预览自动注入上下文'), () => setCtxOpen(v => !v), {
              'data-preview-context': ''
            })),
          h('small', null, msg('下一轮发送消息时将自动向模型提供该目标的交付事实、代码/构建证据与企业规范。')),
          ctxOpen && h('pre', { className: 'wn-ctx-pre', 'data-context-preview-body': '' },
            ctxPreview.loading ? msg('正在生成上下文预览…') : (ctxPreview.text || msg('当前无已授权上下文。')))),
        !target && bindables.length > 0 && (() => {
          const showList = pickerOpen || page.links.length === 0;
          const q = pickerQuery.trim().toLowerCase();
          const filtered = bindables.filter(item =>
            !page.links.some(l => l.kind === item.kind && l.id === item.id && l.requirementId === item.requirementId) &&
            (!q || item.id.toLowerCase().includes(q) || item.title.toLowerCase().includes(q) || item.subtitle.toLowerCase().includes(q))
          ).slice(0, 12);
          return h('div', { key: 'picker', className: 'wn-picker' },
            h('div', { className: 'wn-link-caption' },
              h('strong', { style: { fontSize: '13px' } }, msg('快速绑定需求或任务')),
              page.links.length > 0 && button(showList ? msg('收起') : msg('展开搜索'), () => setPickerOpen(v => !v), {
                'data-toggle-picker': ''
              })),
            showList && h('div', { className: 'wn-picker-body' },
              h('input', {
                type: 'search',
                value: pickerQuery,
                placeholder: msg('搜索需求 ID、任务编号或标题…'),
                'data-bind-search': '',
                className: 'wn-picker-input',
                onChange: (e: any) => setPickerQuery(e.target.value)
              }),
              filtered.length === 0
                ? h('small', null, msg('没有匹配的未绑定目标。'))
                : filtered.map(item => {
                    const labelObj: BindingLabel = {
                      kind: item.kind,
                      id: item.id,
                      requirementId: item.requirementId,
                      requirement: item.requirementId,
                      title: item.title
                    };
                    return h('div', { key: `${item.kind}:${item.id}`, className: 'wn-picker-row', 'data-bindable-id': item.id },
                      h('div', { className: 'wn-picker-meta' },
                        h('span', { className: 'wn-picker-tag' }, item.kind === 'requirement' ? msg('需求') : msg('任务')),
                        h('strong', null, item.id + ' · ' + item.title),
                        h('small', null, item.state + ' · ' + item.subtitle)),
                      h('div', { className: 'wn-link-actions' },
                        button(msg('设为主目标'), () => void update('focus', labelObj), {
                          disabled: busy, 'data-pick-focus': item.id
                        }),
                        button(msg('只关联'), () => void update('attach', labelObj), {
                          disabled: busy, 'data-pick-attach': item.id
                        })));
                  })));
        })(),
        !target && h('div', { key: 'discard', className: 'wn-link-actions' },
          button(names.discard, () => void update('discard'), { disabled: busy }))
      ]);
  }

  function Panel({ target, sessionId }: { target?: BusinessTarget; sessionId?: string }) {
    const selected = React.useSyncExternalStore(subscribe, current);
    const address = choice();
    return h('div', { className: 'wn-binding', 'data-native-binding': '' },
      h('style', null, styles),
      address && (!sessionId || sessionId === address.sessionId) ?
        h(Links, { key: selected + JSON.stringify(target), address, target }) :
        h('p', null, msg('请先在 DSH 选择或新建会话。'), target && button(msg('前往会话'), exit)));
  }
  function Inspector({ target }: { target: BusinessTarget }) {
    const [expanded, toggle] = React.useState(false);
    return h('section', { className: 'wn-link-panel' },
      h('button', { type: 'button', className: 'wn-locate', 'aria-expanded': expanded, 'data-associate': target.id,
        onClick: () => toggle(v => !v) }, icon(h, 'link'), msg('关联会话'), icon(h, expanded ? 'chevron-up' : 'chevron-down')),
      expanded && h(Panel, { target }));
  }

  function Header({ sessionId }: { sessionId: string }) {
    const [enabled, show] = React.useState(false);
    const [expanded, expand] = React.useState(false);
    const dialog = React.useRef<HTMLDialogElement | null>(null);
    React.useEffect(() => {
      let controller: AbortController | undefined;
      const probe = () => {
        controller?.abort();
        controller = new AbortController();
        void fetch(base + '/viewer', { cache: 'no-store', signal: controller.signal })
          .then(r => r.ok ? r.json() : undefined)
          .then(r => show(r?.viewer?.nativeSession === true))
          .catch(() => {});
      };
      probe();
      const unsubPanel = typeof ctx.layout?.panelInfo?.subscribe === 'function'
        ? ctx.layout.panelInfo.subscribe(() => {
            if (ctx.layout.panelInfo.getSnapshot?.().activePanelId === null) probe();
          })
        : undefined;
      return () => { controller?.abort(); unsubPanel?.(); };
    }, [sessionId]);
    if (!enabled) return null;
    return h('span', { className: 'wn-native' },
      h('style', null, styles),
      button(msg('业务关联'), () => { expand(true); dialog.current?.showModal(); }, { 'aria-haspopup': 'dialog' }),
      h('dialog', { ref: dialog, 'aria-label': msg('业务关联'), onClose: () => expand(false), className: 'wn-link-dialog' },
        h('div', { className: 'wn-link-caption' }, h('strong', null, msg('业务关联')), button(msg('关闭'), () => dialog.current?.close())),
        expanded && h(Panel, { sessionId }),
        button(msg('返回需求动态'), () => ctx.layout.selectPanel('worknerve'))));
  }
  ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
    name: 'conversation.session.header.actions', id: 'worknerve-links', inject: (sessionId: string) => ({ sessionId })
  }, Header));
  return {
    exit, Inspector,
    destination() {
      const pending = locate;
      locate = undefined;
      if (pending?.from === current()) return pending;
    }
  };
}

const styles = `
.wn-native { display:flex; align-items:center; flex:none }
.wn-native button,.wn .wn-binding button { color:inherit; background:transparent; cursor:pointer; text-align:left; padding:6px 9px; font-family:inherit; font-size:13px; font-weight:500; line-height:1.5; border:0; border-radius:7px; }
.wn-link-panel { margin:4px 0 12px; }
.wn .wn-binding { background:var(--accent-bg); color:var(--text); padding:10px; border-radius:10px; }
.wn-binding,.wn-native .wn-link-dialog { font-size:13px; font-weight:400; line-height:1.55; overflow-wrap:anywhere; white-space:normal }
.wn-native .wn-link-dialog { margin:auto; padding:18px; width:min(420px,94vw); max-height:85dvh; background:Canvas; color:CanvasText; border:1px solid color-mix(in srgb,currentColor 12%,transparent); border-radius:16px; box-shadow:0 12px 60px #0002; }
.wn-link-dialog::backdrop { background:#0a172e55 }
.wn-link-body { display:grid; gap:6px; margin:7px 0 }
.wn-binding p { margin:2px 0 }
.wn-link-caption,.wn-link-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap }
.wn-link-caption { justify-content:space-between; }
.wn-link-caption strong { font-size:16px }
.wn-binding .wn-link-item { display:grid; gap:3px; margin-top:7px; padding-block:7px; border-top:1px solid color-mix(in srgb,currentColor 14%,transparent) }
.wn-binding small { font-size:12px; opacity:.8; padding-left:8px }
.wn-binding .wn-link-actions button:first-child { background:var(--accent,#2465bd); color:var(--paper,white) }
.wn-native button:hover,.wn .wn-binding button:hover { background:color-mix(in srgb,currentColor 10%,transparent) }
.wn-binding .wn-link-actions button:first-child:hover { background:var(--accent,#2465bd); filter:brightness(.93) }
.wn-binding button:disabled { opacity:.6; cursor:wait }
.wn-auto-ctx { margin-top:8px; padding:10px; border-radius:10px; background:color-mix(in srgb,#15803d 10%,transparent); border:1px solid color-mix(in srgb,#15803d 28%,transparent); display:grid; gap:6px }
.wn-auto-ctx-head { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap }
.wn-auto-ctx-badge { font-weight:600; color:#15803d; font-size:12.5px }
.wn-ctx-pre { margin:4px 0 0; padding:8px; max-height:220px; overflow:auto; font-size:11.5px; line-height:1.45; white-space:pre-wrap; word-break:break-word; background:color-mix(in srgb,Canvas 90%,currentColor 4%); border:1px solid color-mix(in srgb,currentColor 12%,transparent); border-radius:8px; font-family:ui-monospace,SFMono-Regular,Consolas,monospace }
.wn-picker { margin-top:8px; padding-top:8px; border-top:1px solid color-mix(in srgb,currentColor 14%,transparent); display:grid; gap:6px }
.wn-picker-body { display:grid; gap:6px; max-height:260px; overflow:auto }
.wn-picker-input { width:100%; box-sizing:border-box; padding:7px 10px; border-radius:8px; border:1px solid color-mix(in srgb,currentColor 20%,transparent); background:Canvas; color:CanvasText; font-size:13px }
.wn-picker-row { display:grid; gap:4px; padding:7px 8px; border-radius:8px; border:1px solid color-mix(in srgb,currentColor 10%,transparent); background:color-mix(in srgb,currentColor 3%,transparent) }
.wn-picker-meta { display:grid; gap:2px }
.wn-picker-meta strong { font-size:12.5px }
.wn-picker-meta small { padding-left:0 !important; opacity:.75; font-size:11.5px }
.wn-picker-tag { display:inline-block; width:fit-content; padding:1px 6px; border-radius:999px; font-size:11px; font-weight:600; background:color-mix(in srgb,var(--accent,#2465bd) 14%,transparent); color:var(--accent,#2465bd) }
`;
