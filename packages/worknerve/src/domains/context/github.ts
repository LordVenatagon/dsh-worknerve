import type { BusinessTarget, NextGenWorkspaceSnapshot, WorkSummary } from '@worknerve/contracts/nextgen';

// Bound native sessions receive public evidence for the selected Issue only.
// The authorized owner UI may inspect Project fields, the tool never can.
export function githubSummary(snapshot: NextGenWorkspaceSnapshot | undefined, target:BusinessTarget): WorkSummary|undefined {
  const data = snapshot?.repository;
  if (!snapshot || !data || target.kind !== 'requirement' || target.id !== target.requirementId) return;
  const row = data.issues.find(i => 'gh:' + data.databaseId + ':' + i.id === target.id);
  if (!row) return;
  const pulls = data.pulls.filter(p=>p.refs.includes(row.number)).sort((a,b)=>b.number-a.number).slice(0,3);
  const result:WorkSummary = {
    target:{ kind:'requirement', id:target.id, requirementId:target.id, title:row.title, requirement:row.title },
    state:row.state, scheduleCoverage:'unknown', coverage:'partial',
    repository:{ number:row.number, children:row.children.filter(c=>c.relation !== 'historical').map(c=>c.number),
      pullRequests:pulls.map(p=>{
        const head = data.runs.filter(r=>r.sha === p.head && r.event === 'pull_request');
        const merge = data.runs.filter(r=>r.sha === p.merge && r.event === 'push');
        const detail = (checks:typeof head,sha:string) => data.missingRuns.includes(sha)
          ? data.pending ? '读取中' : '未知' : checks.length ?
          checks.filter(r=>r.conclusion === 'success').length + '/' + checks.length + ' 成功' : '未观测';
        return '#' + p.number + ' ' + (p.draft ? 'DRAFT ' : '') + p.state +
          ' · head ' + p.head.slice(0,9) + ' ' + detail(head,p.head) +
          (p.merge ? ' · push ' + p.merge.slice(0,9) + ' ' + detail(merge,p.merge) : '');
      }) },
    version:snapshot.version, sourceRevision:snapshot.sourceRevision, observedAt:snapshot.observedAt
  };
  return new TextEncoder().encode(JSON.stringify(result)).length <= 2048 ? result : undefined;
}
