import type {
  BusinessTarget, NextGenWorkspaceSnapshot, RepositoryRun, WorkSummary
} from '@worknerve/contracts/nextgen';

// The target is an Issue, never a PR number or an unverified mention. Only
// the already-authorized snapshot is read. Project values never enter a Turn.
export function githubSummary(snapshot: NextGenWorkspaceSnapshot | undefined, target: BusinessTarget,
  requested?: number): WorkSummary | undefined {
  const data = snapshot?.repository;
  if (!snapshot || !data || target.kind !== 'requirement' || target.id !== target.requirementId) return;
  const row = data.issues.find(i => 'gh:' + data.databaseId + ':' + i.id === target.id);
  if (!row) return;
  const runs = new Map<string,RepositoryRun[]>();
  for (const run of data.runs) {
    if (!runs.has(run.sha)) runs.set(run.sha,[]);
    runs.get(run.sha)!.push(run);
  }
  const missing = new Set(data.missingRuns);
  const exact = requested !== undefined;
  const inspect = (sha:string,event:string) => {
    const matched = runs.get(sha)?.filter(r=>r.event === event) ?? [];
    const successes = matched.filter(r=>r.status === 'completed' && r.conclusion === 'success').length;
    const failures = matched.filter(r=>r.status === 'completed' &&
      ['failure','timed_out','startup_failure'].includes(r.conclusion ?? ''));
    const waiting = matched.filter(r=>!r.conclusion || r.status !== 'completed').length;
    const other = matched.length - successes - failures.length - waiting;
    const status = missing.has(sha) ? (data.pending ? '读取中' : '未知') : !matched.length ? '未观测' :
      successes + '/' + matched.length + ' 成功' + (failures.length ? '，失败 ' + failures.length : '') +
      (waiting ? '，待定 ' + waiting : '') + (other ? '，其他 ' + other : '');
    return {
      text:(exact ? sha : sha.slice(0,9)) + ' ' + status,
      updated:Math.max(0,...matched.map(r=>Date.parse(r.updatedAt))),
      failure:Math.max(0,...failures.map(r=>Date.parse(r.updatedAt))),
      unknown:missing.has(sha)
    };
  };
  const related = data.pulls.filter(p=>p.refs.includes(row.number) && (!exact || requested === p.number)).map(p=>{
    const head = inspect(p.head,'pull_request'), merge = p.merge ? inspect(p.merge,'push') : undefined;
    return {
      updated:Math.max(Date.parse(p.updatedAt),head.updated,merge?.updated ?? 0),
      failure:Math.max(head.failure,merge?.failure ?? 0), open:p.state === 'OPEN',
      unknown:head.unknown || merge?.unknown,
      text:'PR #' + p.number + ' ' + (p.draft ? 'DRAFT ' : '') + p.state +
        (p.state === 'CLOSED' ? '（未合入）' : '') +
        (exact ? ' · Refs #' + row.number + ' · head / pull_request ' : ' · head ') + head.text +
        (merge ? (exact ? ' · merge / push ' : ' · push ') + merge.text : exact ? ' · 无合入提交' : '')
    };
  }).sort((a,b)=>b.updated-a.updated);
  // A recent run can change the decision even when the PR itself is old.
  // Reserve a place for the last observed open failure and a coverage gap.
  const failed = related.filter(r=>r.failure).sort((a,b)=>Number(b.open)-Number(a.open) || b.failure-a.failure)[0];
  const selected = [...new Set([related[0],failed,related.find(r=>r.unknown),...related])].filter(r=>r !== undefined).slice(0,3);
  const children = exact ? [] : row.children.filter(c=>c.relation !== 'historical').map(c=>c.number);
  const scope = (data.coverage.history ? '历史窗口' : '近期窗口') + ' ' + data.pulls.length + '/' + data.pullsTotal + ' 个 PR。' +
    (exact ? related.length ? '已核实首行引用。' : '本次范围未核实到对所选事项的直接首行 Refs 引用。' :
      '首行直接引用 ' + related.length + ' 个，列出 ' + selected.length + ' 个。') +
    (data.coverage.excludedPulls.length ? '已跳过封存或暂停项。' : '') +
    (data.pulls.length + data.coverage.excludedPulls.length < data.pullsTotal ? '其余未核实。' : '');
  const reason = row.state === 'CLOSED' ? row.reason ?? '未知' : undefined;
  // Preserve the native binding ID, source and check evidence before title
  // text. Count UTF-8 bytes including escaping and never split a code point.
  for (const size of [512,96,36,12]) {
    const title = row.title.length <= size ? row.title : Array.from(row.title).slice(0,size).join('') + '…';
    const clipped = size === 12 && children.length > 6;
    const result:WorkSummary = {
      target:{ kind:'requirement', id:target.id, requirementId:target.id, title, requirement:title },
      state:row.state, changeState:'initial', scheduleCoverage:'unknown', coverage:'partial',
      repository:{ number:row.number, children:clipped ? children.slice(0,6) : children, reason,
        scope:scope + (clipped ? '仅列部分子项。' : ''), pullRequests:selected.map(r=>r.text) },
      version:snapshot.version, sourceRevision:snapshot.sourceRevision, observedAt:snapshot.observedAt
    };
    // Reserve room for comparison state without dropping the current PR checks.
    const maxBytes = size === 12 ? 2048 : 1800;
    if (new TextEncoder().encode(JSON.stringify(result)).length <= maxBytes) return result;
  }
}

// Compare only visible, directly referenced evidence. A selector cannot
// inherit a baseline from a different issue, missing PR, or private plan.
export function githubEvidence(snapshot: NextGenWorkspaceSnapshot, target: BusinessTarget, requested?: number) {
  const data = snapshot.repository;
  if (!data || data.pending) return;
  const issue = data.issues.find(i => 'gh:' + data.databaseId + ':' + i.id === target.id);
  if (!issue) return;
  const pulls = data.pulls.filter(p => p.refs.includes(issue.number) &&
    (requested === undefined || requested === p.number)).sort((a,b) => a.number - b.number);
  if ((requested !== undefined && pulls.length !== 1) ||
      pulls.some(p => data.missingRuns.includes(p.head) || p.merge && data.missingRuns.includes(p.merge))) return;
  const checks = (sha: string | null, event: string) => data.runs.filter(r => r.sha === sha && r.event === event)
    .map(r => [r.source,r.id,r.workflow,r.attempt,r.status,r.conclusion]).sort();
  return {
    '事项标题': issue.title, '事项状态': [issue.state,issue.reason],
    ...(requested === undefined && {
      '子项': issue.children.filter(c => c.relation !== 'historical').map(c => c.number).sort((a,b) => a-b)
    }),
    'PR 状态': pulls.map(p => [p.id,p.number,p.state,p.draft]),
    '头提交': pulls.map(p => p.head),
    '头提交检查': pulls.map(p => checks(p.head,'pull_request')),
    '合入提交': pulls.map(p => p.merge),
    '合入检查': pulls.map(p => checks(p.merge,'push'))
  };
}
