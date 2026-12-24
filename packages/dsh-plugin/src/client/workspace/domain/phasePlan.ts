import { msg, runCount, term } from '../i18n/locale.ts';
import { day, iso, md, taskName } from './data.ts';
import { icon, type UI } from '../shell/ui.ts';

// Rows share the same day coordinate. Only observed runs or named schedule
// dates receive a mark. Never derive a duration from a single deadline.
export function phasePlan(ui: UI, id: string, close: () => void) {
  const { v, h, open } = ui;
  const phase = v.phases.get(id);
  if (!phase) return null;
  const r = v.req.get(phase.requirementId)!;
  const testing = phase.kind === 'verification';
  const rows = phase.tasks.map(t => ({ t, status: v.result(t), runs: v.testRuns.get(t.id) ?? [] }))
    .sort((a,b) => (a.t.plannedDate ?? 'z').localeCompare(b.t.plannedDate ?? 'z'));
  const tone = (s: string) => s === '未通过' ? 'fail' : s === '受阻' ? 'blocked'
    : s === '通过' || s === '已完成' ? 'pass' : s === '进行中' ? 'active' : 'waiting';
  const dates = [v.today, ...rows.flatMap(({ t, runs }) => [t.plannedDate, t.actualDate, ...runs.map(e => v.time(e.at).slice(0,10))])].filter((s): s is string => !!s).map(day);
  const first = Math.min(...dates) - 1;
  const span = Math.max(5, Math.max(...dates) - first + 2);
  const days = span > 31 ? [...new Set(dates.map(iso))].sort() : Array.from({ length: span }, (_,i) => iso(first+i));
  const mark = ui.marks.get(r.id);
  const cell = (d: string, content: unknown) => h('div', { key:d, className:'wn-day-slot' + (d === v.today ? ' now' : '') }, content);
  return h('div', { className:'wn-plan', 'data-pane':'', role:'dialog', 'aria-label':phase.title, 'data-native':'', 'data-phase-plan':id },
    h('div', { className:'wn-plan-top' },
      h('button', { type:'button', onClick:close }, icon(h,'chevron-left'), msg('返回地图')),
      r.title, icon(h,'chevron-right'), h('strong',null,phase.title),
      h('span',{className:'wn-fill'}), msg('交付 '),md(r.currentPlan)),
    h('div',{className:'wn-plan-summary'},
      h('b',null,testing ? msg('测试进度') : msg('分项进度')),
      h('span',null,rows.filter(o=>o.t.state==='done').length,' / ', rows.length, testing ? msg(' 项已执行') : msg(' 项已完成')),
      ...[...new Set(rows.map(o=>o.status))].map(s=>h('strong',{key:s,'data-tone':tone(s)},term(s),' ',rows.filter(o=>o.status===s).length))),
    h('div',{className:'wn-plan-grid',style:{'--days':days.length}},
      h('div',{className:'wn-plan-row header'},h('div',null,testing?msg('测试项 / 负责人'):msg('任务 / 负责人')),h('div',null,msg('当前状态')),
        ...days.map(d=>cell(d,(d===v.today?v.todayLabel+' ':'')+md(d)))),
      ...rows.map(({t,status,runs})=>{
        const inspect = () => open({kind:'task',id:t.id,req:r.id});
        return h('div',{key:t.id,className:'wn-plan-row'},
          h('button',{type:'button','data-track':t.id,onClick:inspect},h('strong',null,taskName(t,phase)),
            h('small',null,t.ownerIds.map(v.name).join('、') || msg('负责人未知'),runs.length?' · '+runCount(runs.length):'')),
          h('button',{type:'button','data-tone':tone(status),onClick:inspect},term(status)),
          ...days.map(d=>{
            const records = runs.filter(e=>v.time(e.at).slice(0,10)===d).reverse();
            if(records.length) return cell(d,records.map(e=>h('button',{key:e.id,type:'button','data-tone':e.type==='test-passed'?'pass':'fail',
              title:e.label,onClick:()=>open({kind:'event',id:e.id,req:r.id})},v.time(e.at).slice(11,16),' ',e.type==='test-passed'?msg('通过'):msg('未通过'))));
            if(t.actualDate===d || t.plannedDate===d) return cell(d,h('button',{type:'button','data-tone':tone(status),onClick:inspect},
              icon(h,t.actualDate===d?'check':'flag',14),t.actualDate===d?msg('完成'):msg('计划')));
            if(mark?.task===t.id && mark.target.kind==='document' && d===v.today) return cell(d,h('button',{type:'button','data-tone':'pass',onClick:()=>ui.read(mark)},icon(h,'document'),mark.label));
            return cell(d,null);
          }));
      })),
    h('small',null,testing?msg('点测试项查看全部轮次，点日期下的结果查看当次记录。'):msg('点任务查看依赖、负责人和交付物。')));
}
export const planStyles = `
.wn .wn-plan { position:absolute;inset:60px 0 0;z-index:10;background:var(--paper);padding:18px 28px;overflow:auto;cursor:default;touch-action:auto }
.wn .wn-plan-top,.wn .wn-plan-summary { display:flex;align-items:center;gap:14px;flex-wrap:wrap;color:var(--muted) }
.wn .wn-plan-top button { color:var(--accent);margin-right:12px;padding:6px }
.wn .wn-plan-summary { margin:30px 0 22px;gap:22px }
.wn .wn-plan-summary b { font-size:23px;color:var(--text) }
.wn .wn-plan-grid { overflow:auto;margin-bottom:18px;border-block:1px solid var(--line) }
.wn .wn-plan-row { display:grid;grid-template-columns:200px 90px repeat(var(--days),minmax(110px,1fr));width:max-content;min-width:100%;min-height:95px;border-top:1px solid var(--fine) }
.wn .wn-plan-row.header { min-height:45px;color:var(--muted);font-size:13px;background:var(--rail);border:0 }
.wn .wn-plan-row > * { display:flex;align-items:center;justify-content:center;flex-direction:column;gap:6px;padding:9px }
.wn .wn-plan-row > :first-child { align-items:flex-start;padding-left:14px;font-size:15px }
.wn .wn-day-slot { border-left:1px solid var(--fine) }
.wn .wn-day-slot.now { background:color-mix(in srgb,var(--accent-bg) 50%,transparent) }
.wn .header .now { color:var(--accent);font-weight:600 }
.wn .wn-day-slot button { padding:5px 8px;font-size:13px;background:var(--wash);white-space:nowrap }
.wn .wn-day-slot button[data-tone=fail] { background:var(--red-bg) }
.wn .wn-day-slot button[data-tone=pass] { background:var(--accent-bg) }
.wn .wn-day-slot button[data-tone=blocked] { background:var(--warn-bg) }
.wn .wn-plan-row:hover:not(.header) { background:var(--rail) }
.wn .wn-plan-row button:hover { text-decoration:underline }
`;
