import type {
  RepositoryView, RepositoryIssue, RepositoryRun, RepositoryPull, ProjectValue, RepositoryChange
} from '@worknerve/contracts/nextgen';
import { canonicalJsonText, parseNextGenDate, parseNextGenInstant } from './nextgen.ts';

const fields = ['Planned Start','Planned End','Actual Start','Actual End','Status','Execution','Stage','Health'];
export const githubScope = 'github.com/LordVenatagon/dsh-worknerve/1485374853/project-1/read-v1';
const check: (ok: unknown) => asserts ok = ok => { if (!ok) throw Error('Invalid repository observation'); };
function text(s: unknown, max=256) {
  check(typeof s === 'string' && s.length <= max && s.trim() && !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s));
  return s;
}
function token(s: unknown) {
  check(typeof s === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(s));
  return s;
}
function sha(s: unknown) {
  check(typeof s === 'string' && /^[0-9a-f]{40}$/.test(s));
  return s;
}
function instant(s: unknown) {
  check(typeof s === 'string' && parseNextGenInstant(s));
  return s;
}
function integer(n: unknown, minimum=1) {
  check(typeof n === 'number' && Number.isSafeInteger(n) && n >= minimum);
  return n;
}
function list(value: unknown, limit:number): any[] {
  check(Array.isArray(value) && value.length <= limit);
  return value;
}
function unique(rows: readonly unknown[]) { check(new Set(rows).size === rows.length); }
const order = (a: {number:number},b:{number:number}) => a.number-b.number;

function project(input: any, definitions: Map<string,string>) {
  check(typeof input.archived === 'boolean' && Object.keys(input.fields).length === fields.length);
  const output: Record<string,ProjectValue> = {};
  for (const [index,key] of fields.entries()) {
    const item = input.fields[key];
    const field = token(item.field);
    check(!definitions.has(key) || definitions.get(key) === field);
    definitions.set(key,field);
    const value = item.value === null ? null : text(item.value,96);
    if (value !== null && index < 4) check(parseNextGenDate(value));
    output[key] = { field, value, ...(index >= 4 && value !== null ? { option:token(item.option) } : {}) };
  }
  unique([...definitions.values()]);
  return { id:token(input.id), archived:input.archived, fields:output };
}

// Only repository native identities enter the graph. Explicit maintained
// interpretation (SELF-HOSTING §3) annotates existing edges, never creates one.
export function mapGithub(raw: any, epoch:number, observedAt:string,
  previous?: { repository?:RepositoryView; observedAt:string }) {
  try {
    check(raw?.repo === 'LordVenatagon/dsh-worknerve' && raw.databaseId === 1485374853);
    const definitions = new Map<string,string>();
    const { history, issuesTotal, excludedIssues, excludedPulls } = raw.coverage;
    check(typeof history === 'boolean');
    const exclusions = (ids:unknown) => list(ids,3).map(n=>{
      check([10,21,33].includes(n));
      return integer(n);
    }).sort((a,b)=>a-b);
    const coverage = { history, issuesTotal:integer(issuesTotal), excludedIssues:exclusions(excludedIssues),
      excludedPulls:exclusions(excludedPulls) };
    unique([...coverage.excludedIssues,...coverage.excludedPulls]);
    const issues: RepositoryIssue[] = list(raw.issues,history ? 251 : 151).map(row => {
      const number = integer(row.number);
      check(row.state === 'OPEN' || row.state === 'CLOSED');
      check((row.state === 'OPEN') === (row.closedAt === null));
      const children = list(row.children,50).map(child => {
        const n = integer(child.number);
        check(number === 2 && n !== number);
        return { id:token(child.id), number:n, relation:n === 4 ? 'historical' as const : [37,149,150,152,156].includes(n) ? 'current' as const : 'native' as const };
      }).sort(order);
      unique(children.map(c=>c.id));
      return { id:token(row.id), number, title:text(row.title,512), state:row.state,
        createdAt:instant(row.createdAt), updatedAt:instant(row.updatedAt),
        closedAt:row.closedAt === null ? null : instant(row.closedAt),
        reason:row.reason === null ? null : token(row.reason),
        ...(row.project !== undefined ? { project:project(row.project,definitions) } : {}), children };
    }).sort(order);
    check(issues.some(r=>r.number === 2) && issues.filter(r=>r.state === 'OPEN').length === integer(raw.openTotal,0));
    const issueCount = issues.length + coverage.excludedIssues.length;
    check(issueCount <= issuesTotal && (!history || issueCount >= Math.min(200,issuesTotal)));
    unique(issues.flatMap(i=>i.project ? [i.project.id] : []));
    for (const issue of issues) for (const edge of issue.children)
      check(issues.some(r=>r.number === edge.number && r.id === edge.id));
    const pulls: RepositoryPull[] = list(raw.pulls,history ? 240 : 12).map(p => {
      check(['OPEN','CLOSED','MERGED'].includes(p.state) && typeof p.draft === 'boolean' &&
        (p.state === 'MERGED') === (p.merge !== null) && (p.mergedAt !== null) === (p.merge !== null) &&
        !(p.draft && p.state === 'MERGED'));
      const refs = list(p.refs,64).map(n=>integer(n)).sort((a,b)=>a-b);
      unique(refs);
      return { id:token(p.id), number:integer(p.number), state:p.state, title:text(p.title,512), draft:p.draft,
        head:sha(p.head), merge:p.merge === null ? null : sha(p.merge),
        mergedAt:p.mergedAt === null ? null : instant(p.mergedAt), updatedAt:instant(p.updatedAt), refs };
    }).sort(order);
    check(pulls.length + coverage.excludedPulls.length === Math.min(integer(raw.pullsTotal,0),history ? 240 : 12));
    check([...issues,...pulls].every(row=>![10,21,33].includes(row.number)));
    unique([...issues,...pulls].map(r=>r.number));
    unique([...issues,...pulls].map(r=>r.id));
    const runs: RepositoryRun[] = list(raw.runs,4800).map(r => {
      check(pulls.some(p=>p.head === r.sha || p.merge === r.sha));
      check(r.source === 'suite' || r.source === 'run');
      return { source:r.source, id:integer(r.id), workflow:integer(r.workflow), attempt:integer(r.attempt), name:text(r.name),
        sha:sha(r.sha), event:token(r.event), status:token(r.status),
        conclusion:r.conclusion === null ? null : token(r.conclusion), updatedAt:instant(r.updatedAt) };
    }).sort((a,b)=>a.id-b.id);
    unique(runs.map(r=>r.id));
    const missingRuns = list(raw.missingRuns,history ? 480 : 24).map(sha).sort();
    unique(missingRuns);
    const attempted = new Set(pulls.flatMap(p=>p.merge ? [p.head,p.merge] : [p.head]));
    check(typeof raw.pending === 'boolean' && (!raw.pending || missingRuns.length === attempted.size));
    check(missingRuns.every(s=>attempted.has(s) && !runs.some(r=>r.sha === s)));
    const prior = previous?.repository;
    const compatible = prior?.accessEpoch === epoch;
    const content = { repo:'LordVenatagon/dsh-worknerve', databaseId:1485374853, openTotal:raw.openTotal,
      pullsTotal:raw.pullsTotal, coverage, issues,pulls,runs,missingRuns,pending:raw.pending,accessEpoch:integer(epoch) } as const;
    if (compatible && prior) {
      check((prior.coverage?.history ?? false) === history);
      check(prior.issues.every(before=>issues.some(now=>now.id === before.id && now.number === before.number)));
      const {changes:_, ...old} = prior;
      if (canonicalJsonText(old) === canonicalJsonText(content)) return { status:'unchanged' } as const;
      for (const value of [...issues,...pulls]) {
        const last = [...prior.issues,...prior.pulls].find(p=>p.id === value.id);
        check(!last || last.number === value.number && Date.parse(last.updatedAt) <= Date.parse(value.updatedAt));
      }
      for (const run of runs) {
        const oldRun = prior.runs.find(r=>r.id === run.id);
        check(!oldRun || oldRun.attempt < run.attempt || oldRun.attempt === run.attempt &&
          Date.parse(oldRun.updatedAt) <= Date.parse(run.updatedAt));
      }
    }
    const changes: RepositoryChange[] = [];
    if (compatible && prior && previous) {
      for (const row of issues) {
        const old = prior.issues.find(i=>i.id === row.id);
        if (!old) continue;
        // Keep only history that is still readable for this exact field.
        // A removed item, field redefinition or fresh grant breaks continuity.
        for (const change of prior.changes) {
          if (change.issue !== row.id) continue;
          const key = change.field;
          if (key === 'Issue' || (old.project && row.project && !row.project.archived &&
              !old.project.archived && old.project.id === row.project.id &&
              old.project.fields[key]?.field === row.project.fields[key]?.field &&
              row.project.fields[key]?.value !== null)) changes.push(change);
        }
        const compare = (field:string, a:string|null,b:string|null) => {
          if (a && b && a !== b) changes.push({issue:row.id, field, prior:a, next:b,
            previousObservation:previous.observedAt, observation:observedAt});
        };
        compare('Issue',old.state,row.state);
        if (!old.project || !row.project || old.project.id !== row.project.id ||
          old.project.archived || row.project.archived) continue;
        for (const key of fields) {
          const a = old.project.fields[key], b = row.project.fields[key];
          if (a.field === b.field) compare(key,a.value,b.value);
        }
      }
    }
    changes.sort((a,b)=>Date.parse(a.observation)-Date.parse(b.observation));
    const repository:RepositoryView = { ...content, changes:changes.slice(-128) };
    check(JSON.stringify(repository).length <= 1024*1024);
    return { status:'ok', repository } as const;
  } catch { return { status:'invalid' } as const; }
}
