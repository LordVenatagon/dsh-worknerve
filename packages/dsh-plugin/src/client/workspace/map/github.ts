import { createLanguagePicker } from '../shell/languagePicker.ts';
import { msg, term as fieldCaption, useLanguage } from '../i18n/locale.ts';
import type {
  NextGenWorkspaceSnapshot, RepositoryIssue, RepositoryPull, RepositoryRun
} from '@worknerve/contracts/nextgen';
import { useColorScheme } from '../shell/colorScheme.ts';
import type { ThemeBridge, WorkbenchReact } from '../../atlas/WorkbenchApp.ts';
import type { NativeUI } from '../session/native.ts';
import { styles } from '../styles/styles.ts';
import { githubStyles } from '../styles/githubStyles.ts';
import { icon } from '../shell/ui.ts';

const state = (item:RepositoryIssue|RepositoryPull) => item.state === 'MERGED' ? msg('已合入') :
  item.state === 'CLOSED' ? ('draft' in item ? msg('关闭未合入') : msg('已关闭')) :
  'draft' in item && item.draft ? msg('草稿') : msg('开放');
const closure = (item:RepositoryIssue) => item.state === 'CLOSED' ?
  msg('关闭原因 · ') + (item.reason === 'NOT_PLANNED' ? msg('不再计划 (NOT_PLANNED)') :
    item.reason === 'COMPLETED' ? msg('已完成 (COMPLETED)') : item.reason ?? msg('未知')) : '';
const recent = (a:RepositoryPull,b:RepositoryPull) => Date.parse(b.updatedAt)-Date.parse(a.updatedAt);
const key = (item:RepositoryIssue|RepositoryPull) => 'gh:1485374853:' + item.id;
const at = (s:string) => s.replace('T',' ').slice(0,19) + ' UTC';
const due = (i:RepositoryIssue) => i.project?.archived ? null : i.project?.fields['Planned End'].value;
const captions:Record<string,string> = { 'Planned Start':'计划开始','Planned End':'计划结束',
  'Actual Start':'实际开始','Actual End':'实际结束',Status:'看板状态',Execution:'执行',Stage:'阶段',Health:'健康' };

type Props = { snapshot:NextGenWorkspaceSnapshot; revoke:()=>void };
type Entry = { number:number; scroll:number };

export function createGithubWorkspace(React:WorkbenchReact,theme?:ThemeBridge,native?:NativeUI) {
  const h = React.createElement;
  const LanguagePicker = createLanguagePicker(React);
  const layout = React.useLayoutEffect ?? React.useEffect;
  const label = (value:string) => h('small',null,value);
  const link = (path:string,title:string) => h('a',{href:'https://github.com/LordVenatagon/dsh-worknerve/'+path,
    target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer'},title,' ↗');
  const badge = (item:RepositoryIssue|RepositoryPull) =>
    h('span',{className:'gh-state','data-state':item.state},state(item));
  return function GithubWorkspace({snapshot,revoke}:Props) {
    const data = snapshot.repository!;
    const {issues,pulls,runs,coverage} = data;
    const range = (coverage.history ? msg('历史窗口') : msg('近期窗口')) + ' · ' + pulls.length + '/' + data.pullsTotal + msg(' 个 PR');
    const issueRange = issues.length + '/' + coverage.issuesTotal + msg(' 个事项');
    const skipped = coverage.excludedPulls.length;
    const outside = data.pullsTotal - pulls.length - skipped;
    const hint = (skipped ? msg('，跳过 ')+skipped+msg(' 个封存或暂停项') : '') + (outside ? msg('，另有 ')+outside+msg(' 个未核实') : '');
    const runsBySha = new Map<string,RepositoryRun[]>();
    for (const run of runs) {
      if (!runsBySha.has(run.sha)) runsBySha.set(run.sha,[]);
      runsBySha.get(run.sha)!.push(run);
    }
    const missingChecks = new Set(data.missingRuns);
    function status(sha:string,event:string) {
      if (missingChecks.has(sha)) return data.pending ? msg('读取中') : msg('未核实');
      const matching = runsBySha.get(sha)?.filter(r=>r.event === event) ?? [];
      if (!matching.length) return msg('未观测');
      const failed = matching.filter(r=>r.conclusion === 'failure' || r.conclusion === 'timed_out').length;
      const passed = matching.filter(r=>r.conclusion === 'success' && r.status === 'completed').length;
      return failed ? msg('失败 ') + failed : passed + '/' + matching.length + msg(' 成功');
    }
    const checkText = (item:RepositoryPull) => 'PR ' + status(item.head,'pull_request') +
      (item.merge ? msg(' · 合入 ') + status(item.merge,'push') : '');
    const [query,search] = React.useState('');
    const [tab,select] = React.useState<'issues'|'pulls'>('issues');
    const [number,choose] = React.useState(2);
    const [mobile,peek] = React.useState(false);
    const [stack,remember] = React.useState<Entry[]>([]);
    const [access,toggle] = React.useState(false);
    const [filter,limit] = React.useState<'all'|'open'|'unscheduled'|'changed'>('all');
    const { choice, language } = useLanguage(React);
    const { dark } = useColorScheme(React, theme);
    const panel = React.useRef<HTMLElement|null>(null);
    const restore = React.useRef<number|null>(null);
    const find = React.useRef<HTMLInputElement|null>(null);
    const issue = issues.find(i=>i.number === number);
    const pull = pulls.find(p=>p.number === number);
    const related = pulls.filter(p=>p.refs.includes(number)).sort(recent);
    const changes = data.changes.filter(c=>c.issue === issue?.id).reverse();
    function open(n:number,follow=false) {
      const scroll = panel.current?.scrollTop ?? 0;
      remember(previous=>follow ? [...previous.slice(-15),{ number,scroll }] : []);
      restore.current = 0;
      choose(n);
      peek(true);
    }
    function back() {
      const entry = stack.at(-1);
      if (!entry) return peek(false);
      restore.current = entry.scroll;
      choose(entry.number);
      remember(stack.slice(0,-1));
    }
    layout(()=>{
      const target = native?.destination();
      const row = target && issues.find(i=>key(i) === target.requirementId);
      if (row) open(row.number);
    },[]);
    layout(()=>{
      if (panel.current && restore.current !== null) {
        panel.current.scrollTop = restore.current;
        panel.current.focus({preventScroll:true});
        restore.current = null;
      }
    },[number,mobile]);
    const rowText = (item:RepositoryIssue|RepositoryPull) => [
      '#' + item.number,item.title,state(item),item.state,
      ...('refs' in item ? [item.head,item.merge,checkText(item),...item.refs.map(n=>'Refs #'+n)] : [closure(item)])
    ].join(' ').toLowerCase();
    const term = query.trim().toLowerCase();
    const words = term.split(/\s+/);
    const matches = (item:RepositoryIssue|RepositoryPull) => {
      if (!term) return true;
      if (/^#\d+$/.test(term)) return '#'+item.number === term;
      const text = rowText(item);
      return words.every(word=>text.includes(word));
    };
    const rows = (tab === 'issues' ? issues : [...pulls].sort(recent)).filter(item=>matches(item) &&
      (tab === 'pulls' || filter === 'all' || (filter === 'open' ? item.state === 'OPEN' :
        filter === 'changed' ? data.changes.some(c=>c.issue === item.id) : 'children' in item && !due(item))));
    const button = (title:string,fn:()=>void,props:object={})=>h('button',{type:'button',onClick:fn,...props},title);
    function tree(item:RepositoryIssue|RepositoryPull,note:string) {
      return h('button',{key:item.id,type:'button',className:'gh-tree',onClick:()=>open(item.number,true),
        'data-related':item.number}, h('span',null,h('b',null,'#'+item.number),' ',item.title,label(note)),badge(item),icon(h,'arrow'));
    }
    function checks(title:string,sha:string,event:string,other=false) {
      const matched = runsBySha.get(sha)?.filter(r=>other ? r.event !== event : r.event === event) ?? [];
      const missing = missingChecks.has(sha);
      if (other && matched.length === 0) return;
      return h('section',{className:'gh-checks','data-runs':other ? 'other' : event},
        h('h3',null,title,' ',other ? '' : label(event)),
        link('commit/'+sha,sha),
        missing ? label(data.pending ? msg('正在读取运行记录…') : msg('这次未能核实运行记录')) :
          matched.length ? matched.map((r:RepositoryRun)=>h('div',{key:r.id,className:'gh-run'},
            h('div',null,link('actions/runs/'+r.id+'/attempts/'+r.attempt,r.name),
              label((r.source === 'suite' ? msg('检查套件 · ') : msg('工作流 · '))+r.event+' · #'+r.id+' / '+r.attempt+' · '+at(r.updatedAt))),
            h('b',{'data-conclusion':r.conclusion},r.conclusion ?? r.status))) : label(msg('没有观测到匹配的运行')));
    }
    function issuePanel(i:RepositoryIssue) {
      const parent = issues.find(p=>p.children.some(c=>c.id === i.id));
      const relation = (kind?:string)=>kind === 'historical' ? msg('历史关系 · 原生链接仍在') :
        kind === 'current' ? msg('现行子项') : msg('原生子项');
      return h('div',{key:i.id},
        h('div',{className:'gh-reference'},badge(i),link('issues/'+i.number,'Issue #'+i.number),
          i.state === 'CLOSED' ? label(closure(i)) : i.reason && label(i.reason),label(msg('更新于 ')+at(i.updatedAt))),
        h('h2',null,i.title),
        native && h(native.Inspector,{target:{kind:'requirement',id:key(i),requirementId:key(i)}}),
        h('section',null,h('h3',null,'Project #1',label(i.project?.archived ? msg('已归档 · 仅供追溯') : msg('私有 · 仅本机'))),
          !i.project ? label(msg('未取得此事项的项目记录，排期与状态未知。')) :
          h('dl',{className:'gh-fields'},...Object.entries(i.project.fields).map(([field,value])=>
            h('div',{key:field,'data-project-field':field},h('dt',null,captions[field] ? fieldCaption(captions[field]) : field),
              h('dd',{'data-null':value.value === null},value.value ?? msg('未填写'))))),
          i.project && !i.project.archived && !due(i) && label(msg('没有确认的计划结束日，不计算逾期。')),
          !!changes.length && h('div',{className:'gh-history'},h('b',null,msg('相邻观察发生变化')),
            changes.map((c,index)=>h('p',{key:c.field+index},captions[c.field] ? fieldCaption(captions[c.field]) : c.field,'　',c.prior,' → ',c.next,
              h('br',null),label(at(c.previousObservation)+msg(' 至 ')+at(c.observation)+msg('，非实际变更时刻')))))),
        (parent || i.children.length > 0) && h('section',null,h('h3',null,msg('事项关系')),
          parent && tree(parent,msg('上级事项 · ')+relation(parent.children.find(c=>c.id === i.id)?.relation)),
          ...i.children.map(c=>tree(issues.find(row=>row.id===c.id)!,relation(c.relation)))),
        h('section',null,h('h3',null,msg('引用此事项的 PR'),label(range+hint)),
          related.length ? related.map(p=>tree(p,'Refs #'+i.number+' · '+at(p.updatedAt)+' · '+checkText(p))) :
            label(msg('本次范围内没有明确的首行 Refs 引用。'))),
        h('details',null,h('summary',null,msg('核对来源标识')),
          h('p',null,'Issue　',i.id), h('p',null,msg('创建于 '),at(i.createdAt)),
          i.closedAt && h('p',null,msg('关闭于 '),at(i.closedAt)),
          i.project && h('div',null,h('p',null,'Project item　',i.project.id),
            ...Object.entries(i.project.fields).map(([k,v])=>h('p',{key:k},k,'　',v.field,v.option ? ' / '+v.option : '')))));
    }
    function pullPanel(p:RepositoryPull) {
      return h('div',{key:p.id},
        h('div',{className:'gh-reference'},badge(p),link('pull/'+p.number,'PR #'+p.number),
          label((p.mergedAt ? msg('合入于 ') : msg('更新于 '))+at(p.mergedAt ?? p.updatedAt))),
        h('h2',null,p.title),
        h('section',null,h('h3',null,msg('首行引用')),
          p.refs.length ? p.refs.map(n=>{
            const row = issues.find(i=>i.number===n);
            const pr = pulls.find(other=>other.number === n);
            return row ? tree(row,'Refs #'+n+msg(' · 事项')) :
              pr && pr.id !== p.id ? tree(pr,'Refs #'+n+msg(' · 引用另一个 PR')) :
                h('p',{key:n},'Refs #'+n+' · '+(pr ? msg('引用当前 PR') : msg('范围外，类型未核实')));
          }) : label(msg('未读到明确的首行 Refs 引用。'))),
        checks(msg('PR 头提交'),p.head,'pull_request'),
        p.merge ? checks(msg('合入提交'),p.merge,'push') : h('p',null,msg('未合入，无合入提交可核对。')),
        checks(msg('同一头提交的其他触发'),p.head,'pull_request',true),
        p.merge && p.merge !== p.head && checks(msg('同一合入提交的其他触发'),p.merge,'push',true),
        h('details',null,h('summary',null,msg('核对来源标识')),
          h('p',null,'PR　',p.id),h('p',null,'head　',p.head),p.merge && h('p',null,'merge　',p.merge)));
    }
    return h('section',{className:'wn wn-gh',lang:language,'data-mp-app':'github','data-detail':mobile,'data-theme':dark?'dark':'light',
      onKeyDown:(e:KeyboardEvent)=>{
        if (e.key === 'Escape') { if (access) toggle(false); else back(); }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault(); peek(false); requestAnimationFrame(()=>find.current?.focus());
        }
      }},
      h('style',null,styles+githubStyles),
      h('header',null,native && button(msg('返回会话'),native.exit,{'data-exit-workspace':''}),
        h('strong',null,'dsh-worknerve'),label(coverage.history ? msg('GitHub 只读 · 历史核对') : msg('GitHub 只读')),h('span',{className:'wn-fill'}),
        h(LanguagePicker, { choice }),
        button(msg('来源与权限'),()=>toggle(!access),{'aria-expanded':access}),
        button(msg('撤销授权'),revoke,{'data-github-revoke':''})),
      access && h('div',{className:'gh-access'},
        h('strong',null,data.repo+'　'+data.databaseId),
        h('p',null,coverage.history ? msg('最近更新的 200 个事项和 240 个 PR，另含 #2 及其原生子项。') :
          msg('开放事项、#2 原生子项、持续跟踪的关闭事项与最近更新的 12 个 PR。')),
        h('p',null,issueRange,'，',range,msg('。跳过封存和暂停项，范围外的记录未核实。只识别首行 Refs。')),
        h('p',null,msg('Project #1 只读日期、阶段和状态。私有字段不会进入会话。CI 按提交与触发类型核对，不决定事项完成。')),
        h('p',null,msg('在启动终端输入 refresh 刷新，revoke 撤权。10 分钟未刷新将自动关闭读取。已交付的本机记录保留。'))),
      h('div',{className:'gh-split'},
        h('aside',null,h('div',{className:'gh-tools'},
          h('div',null,button(msg('事项 ')+issues.length+'/'+coverage.issuesTotal,()=>select('issues'),{'aria-pressed':tab==='issues'}),
            button((coverage.history ? msg('历史 PR ') : msg('近期 PR '))+pulls.length,()=>select('pulls'),{'aria-pressed':tab==='pulls'})),
          h('input',{type:'search',value:query,ref:find,'aria-label':msg('搜索事项或 PR'),placeholder:msg('按编号或标题搜索　Ctrl K'),
            onChange:(e:any)=>search(e.target.value)}),
          tab==='issues' && h('div',null,...(['all','open','unscheduled','changed'] as const).map((f,index)=>
            button([msg('全部'),msg('开放 ')+data.openTotal,msg('无结束日'),msg('有变更')][index],()=>limit(f),{key:f,'aria-pressed':filter===f})))),
          h('div',{className:'gh-list'},...rows.map(item=>h('button',{key:item.id,type:'button','aria-current':item.number===number,
            'data-github-item':item.number,onClick:()=>open(item.number)},h('div',null,h('b',null,'#'+item.number),' ',item.title),
            h('div',null,badge(item),label('children' in item ? closure(item) || (due(item) ? msg('计划结束 ')+due(item) : msg('未确认结束日')) :
              checkText(item)+' · '+at(item.updatedAt).slice(0,10))))),
            !rows.length && h('p',null,msg('当前筛选中没有匹配的记录。'),tab==='pulls' ? range+hint : issueRange+msg('，其余未核实。')))),
        h('article',{ref:panel,tabIndex:-1,'data-github-selected':number},
          (mobile || stack.length>0) && button(stack.length?msg('← 返回 #')+stack.at(-1)!.number:msg('← 事项列表'),back,{className:stack.length?'gh-back':'gh-mobile'}),
          issue ? issuePanel(issue) : pull ? pullPanel(pull) : h('p',null,msg('所选对象已超出当前核实范围。')))),
      h('footer',null,label(msg('观察于 ')+at(snapshot.observedAt)+' · v'+snapshot.version),
        h('span',{role:'status'}, data.pending ? msg('正在核对 CI…') : data.missingRuns.length ? msg('部分提交的 CI 待核实') : msg('已核对 ')+runs.length+msg(' 条运行记录'))));
  };
}
