import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createSurface } from '../../packages/dsh-plugin/src/client/workspace/shell/surface.ts';
import { msg, useLanguage } from '../../packages/dsh-plugin/src/client/workspace/i18n/locale.ts';
import { md, projectLocal } from '../../packages/dsh-plugin/src/client/workspace/domain/data.ts';
import { icon } from '../../packages/dsh-plugin/src/client/workspace/shell/ui.ts';

const runs = JSON.parse(document.getElementById('runs').textContent);
const viewer = { personId: 'P-ZHOU', binding: 'synthetic-demo', label: '合成演示身份', calendarSimulation: true };
const Surface = createSurface(React);
const routes = [
  ['calendar', '共享日历', 'map'],
  ['schedule', '两次改期', 'change'],
  ['migration', '迁移复测', 'activity']
];
const route = () => routes.find(([id]) => location.hash === '#' + id)?.[0] ?? 'calendar';
const steps = {
  calendar: [
    ['R-104 仅 1/4 项通过。', '接收新动态'],
    ['R-103 从 12/14 改到 12/30。点「动态」查改期依据。', '接收修复'],
    ['回执映射已修复，数据一致性检查仍未通过。', '接收复测'],
    ['打开「迁移复测」，跟着第三轮失败看发布条件。', '进入复测']
  ],
  schedule: [
    ['R-101 原定 12/18 交付。会话已读过这版计划。', '接收第一次改期'],
    ['联调窗口后移。点「动态」查看 12/20 的依据。', '接收第二次改期'],
    ['增加回退演练。交付改到 12/22，验证仍在 12/20。', '核对会话']
  ],
  migration: [
    ['R-104 第三轮还缺 3 条回执。保持选中，跟进修复。', '接收新动态'],
    ['R-103 改期、R-101 清单修订。当前测试仍未通过。', '接收修复'],
    ['回执映射已修复。复测前仍以第三轮结果为准。', '接收复测'],
    ['第四轮通过，另两个版本未通过。能发布吗？', '看发布决策']
  ]
};

// Only these fixed targets are offered. A URL never supplies an object ID.
const replays = {
  calendar: {},
  schedule: {
    destination: { kind: 'requirement', id: 'R-101' },
    sourceNote: '用底部按钮依次接收两次改期。在动态里打开具体记录，核对发生时间、新计划和来源。'
  },
  migration: { destination: { kind: 'event', id: 'CHECK-T-104-4-4-failed', req: 'R-104' } },
  release: { destination: { kind: 'phase', id: 'PH-104-5', req: 'R-104' } }
};

function Session({ reads }) {
  const [first, latest, repeat] = reads;
  const [again, setAgain] = useState(false);
  return <>
    <h2 id="dialog-title">{msg('R-101 的交付日变了吗？')}</h2>
    <p>{msg('同一绑定会话的合成记录。两次改期都发生在前两次读取之间。')}</p>
    <ol className="receipts">
      <li><h3>{msg('首次读取')}</h3>{msg('计划交付 ')}{first.currentPlan}</li>
      <li><h3>{msg('再次读取 · 当前交付 ')}{latest.currentPlan}</h3>
        {latest.changes.map(({ prior, next, basis }) =>
          <div key={basis.id}><strong>{md(prior)} → {md(next)}</strong>　{basis.label}<small>{basis.source} / {basis.id}</small></div>)}
      </li>
      {again && <li role="status"><h3>{msg('第三次读取')}</h3>{msg('本次核对范围无新增。交付日仍为 ')}{repeat.currentPlan}{document.documentElement.lang === 'en' ? '.' : '。'}</li>}
    </ol>
    <button className="advance" onClick={e => again ? e.currentTarget.closest('dialog').close() : setAgain(true)}>
      {again ? msg('返回地图') : msg('再读一次')}
    </button>
  </>;
}

function Dialog({ onClose, children }) {
  const ref = useRef(null);
  useLayoutEffect(() => { ref.current.showModal(); }, []);
  return <dialog className="demo-info" ref={ref} onClose={onClose} aria-labelledby="dialog-title">
    <button className="dismiss" aria-label={msg('关闭演示说明')} onClick={() => ref.current.close()}>{icon(React.createElement, 'close', 17)}</button>
    {children}
  </dialog>;
}

function Demo({ mode, reset }) {
  const { language } = useLanguage(React);
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.title = 'DSH WorkNerve · ' + (language === 'en' ? 'Shared calendar and work map' : '共享日历与业务地图');
  }, [language]);
  const schedule = mode === 'schedule';
  const { frames, reads, nextCalendar } = schedule ? runs.schedule : runs.portfolio;
  const [step, setStep] = useState(0);
  const [adjusted, setAdjusted] = useState(false);
  const [access, setAccess] = useState('open');
  const [seen, setSeen] = useState(new Set());
  const [dialog, setDialog] = useState('');
  const [destination, setDestination] = useState(mode);
  const [visit, setVisit] = useState();
  const [focused, setFocused] = useState('');
  const view = useMemo(() => {
    const frame = frames[step];
    return projectLocal(adjusted ? { ...frame, workCalendar: nextCalendar } : frame, viewer);
  }, [step, adjusted, frames, nextCalendar, language]);

  const control = action => {
    if (action === 'next') setStep(Math.min(step + 1, frames.length - 1));
    if (action === 'calendar-next') setAdjusted(true);
    if (action === 'revoke') {
      setAccess('revoked');
      setDialog('');
      setSeen(new Set(view.snapshot.unread.map(item => item.receipt)));
    }
  };
  const replay = useMemo(() => {
    if (mode === 'calendar') return { destination: visit, onFocusChange: setFocused, allowScenes: true };
    const scene = replays[destination];
    return scene.sourceNote ? { ...scene, sourceNote: msg(scene.sourceNote) } : scene;
  }, [destination, language, mode, visit]);
  const intro = mode === 'calendar' && step === 0;
  const testing = focused === 'PH-104-4';
  const failed = focused === replays.migration.destination.id;
  const inspect = () => setVisit(testing ? { ...replays.migration.destination }
    : { kind: 'phase', id: 'PH-104-4', req: 'R-104' });
  const release = destination === 'release';
  const [note, action] = release ? [msg('4 项验证只通过 1 项。点「异常回退演练」查原因。'), msg('重新演练')] : steps[mode][step].map(msg);
  function advance() {
    if (step < frames.length - 1) control('next');
    else if (schedule) setDialog('session');
    else if (mode === 'calendar') location.hash = 'migration';
    else if (release) reset();
    else setDestination('release');
  }

  return <>
    <main className="stage">
      {access === 'open' && <Surface replay={replay}
        view={view} schedule={schedule ? 'current' : undefined}
        refreshing={false} pendingAction={null} failure="" control={control}
        canRemember={() => access === 'open'} seen={seen}
        markSeen={id => setSeen(previous => new Set(previous).add(id))} />}
      {access !== 'open' && <section className="blocked" role="status">
        {access === 'revoked'
          ? <><h2>{msg('已撤销合成授权')}</h2><p>{msg('当前地图和详情已关闭。此处仅模拟界面变化。')}</p>
            <button className="advance" onClick={() => setAccess('granted')}>{msg('恢复合成授权')}</button></>
          : <><h2>{msg('合成授权已恢复')}</h2><button className="advance" onClick={() => setAccess('open')}>{msg('重新连接并读取')}</button></>}
      </section>}
    </main>
    <footer className="guide">
      <nav aria-label={msg('切换演示场景')}>
        {routes.map(([id, title, name]) => <a key={id} href={'#' + id}
          aria-current={mode === id ? 'page' : undefined}>{icon(React.createElement, name, 17)}{msg(title)}</a>)}
      </nav>
      {access === 'open' && <div className="cue">
        <span className="progress" aria-label={language === 'en' ? `Step ${step + 1} of ${frames.length}` : `第 ${step + 1} 帧，共 ${frames.length} 帧`}>
          {frames.map((s, i) => <i key={s.version} data-reached={step >= i} />)}
        </span>
        <span aria-live="polite">{intro && failed ? msg('第三轮还缺 3 条回执。')
          : intro && testing ? msg('数据一致性检查未通过。') : note}{intro && !failed &&
          <button className="open-stage" onClick={inspect}>
            {msg(testing ? '查看第三轮' : '查看迁移测试')}{icon(React.createElement, 'chevron-right', 17)}
          </button>}</span>
        <button className="advance" onClick={advance}>{action}{icon(React.createElement, 'arrow', 17)}</button>
      </div>}
      <div className="extras">
        <button aria-label={msg('从头演示')} title={msg('从头演示')} onClick={reset}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 3v5h5M3.5 7.5A7 7 0 1 1 4 14" />
          </svg>
        </button>
        <button aria-label={msg('演示说明')} title={msg('演示说明')} onClick={() => setDialog('about')}>{icon(React.createElement, 'help', 17)}</button>
      </div>
    </footer>
    {dialog && <Dialog onClose={() => setDialog('')}>
      {dialog === 'session' ? <Session reads={reads} /> : <>
        <h2 id="dialog-title">{msg('WorkNerve 交互演示')}</h2>
        <p>{msg('点需求名看全程，点阶段时间条看这段工作。总览用 Ctrl + 滚轮缩放，进入后按住 Ctrl 向下滚一下就能回到原处。滚动日期栏微调时间，长滑或点序号切换阶段，Esc 逐级返回。')}</p>
        <p>{msg('「两次改期」从 12 月 15 日的独立来源开始。「共享日历」和「迁移复测」使用 12 月 16 日的另一组合成记录。')}</p>
        <p>{msg('今天线跟随设备本地时间。交付判断按演练日期计算，点左上角观察日或使用地图工具可定位。页面回放构建时生成的公开合成数据。已读和授权操作只影响本次演示。这里没有接入 DSH 会话、企业系统或在线模型。')}</p>
        <a href="https://github.com/LordVenatagon/dsh-worknerve">{msg('查看项目与本机试用说明')}</a>
      </>}
    </Dialog>}
  </>;
}

const root = createRoot(document.getElementById('demo'));
let visit = 0;
function open() {
  root.render(<Demo key={++visit} mode={route()} reset={open} />);
}
window.addEventListener('hashchange', open);
open();
