// Fixed read plan for #5. Only the trusted launcher supplies this transport.
// No caller controls a URL, repository, command, GraphQL field or page size.
export type GithubRead = (request: { query: string; variables?: Record<string, unknown> } |
  { sha: string; page: number }, signal: AbortSignal) => Promise<any>;
const owner = 'LordVenatagon', name = 'dsh-worknerve';
const repo = owner + '/' + name;
const databaseId = 1485374853;
const names = ['Planned Start', 'Planned End', 'Actual Start', 'Actual End', 'Status', 'Execution', 'Stage', 'Health'];
const isId = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{4,128}$/.test(value);
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('incomplete');
}
const scope = `
  viewer { id login }
  user(login:"LordVenatagon") { id projectV2(number:1) { id number } }
  repository(owner:"LordVenatagon", name:"dsh-worknerve") { id databaseId nameWithOwner isPrivate }
`;
const issueFields = `
  __typename id number title state stateReason createdAt updatedAt closedAt
  repository { id databaseId }
  projectItems(first:50, includeArchived:true) {
    nodes { id project { id } }
    pageInfo { hasNextPage }
  }
`;
const inventory = `query($after:String) { ${scope}
  records:repository(owner:"LordVenatagon", name:"dsh-worknerve") {
    id
    issues(states:OPEN,first:50,after:$after,orderBy:{field:CREATED_AT,direction:ASC}) {
      totalCount nodes { ${issueFields} } pageInfo { hasNextPage endCursor }
    }
    recentClosed:issues(states:CLOSED,first:100,orderBy:{field:UPDATED_AT,direction:DESC}) {
      nodes { id number } pageInfo { hasNextPage }
    }
    root:issue(number:2) {
      ${issueFields}
      subIssues(first:50) { totalCount nodes { ${issueFields} } pageInfo { hasNextPage } }
    }
    pullRequests(first:12,orderBy:{field:UPDATED_AT,direction:DESC}) {
      totalCount nodes { id number title state isDraft headRefOid mergeCommit { oid } mergedAt updatedAt body }
    }
  }
  catalog:user(login:"LordVenatagon") { projectV2(number:1) {
    id fields(first:100) { nodes { ... on ProjectV2FieldCommon { id name dataType } } pageInfo { hasNextPage } }
  } }
}`;
const fields = `query($ids:[ID!]!) { ${scope}
  nodes(ids:$ids) {
    ... on ProjectV2Item {
      id isArchived project { id }
      content { __typename ... on Issue { id number updatedAt repository { id databaseId } } }
      ${names.map((key,i) => `f${i}:fieldValueByName(name:"${key}") {
        __typename
        ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2FieldCommon { id } } }
        ... on ProjectV2ItemFieldSingleSelectValue { name optionId field { ... on ProjectV2FieldCommon { id } } }
      }`).join('\n')}
    }
  }
}`;
const verify = `query($ids:[ID!]!) { ${scope}
  nodes(ids:$ids) {
    __typename
    ... on Issue { id number updatedAt repository { id } }
    ... on PullRequest { id number updatedAt headRefOid mergeCommit { oid } repository { id } }
  }
}`;

export async function readGithub(read: GithubRead, signal: AbortSignal, tracked: readonly string[] = [],
  baseline?: (value: unknown) => void) {
  let viewer: string | undefined, project: string | undefined, repository: string | undefined;
  class ScopeMismatch extends Error {}
  const request = async (query: string, variables: Record<string, unknown>) => {
    signal.throwIfAborted();
    const response = await read({ query, variables }, signal);
    signal.throwIfAborted();
    const d = response?.data;
    if (!d) throw new ScopeMismatch();
    if (!(d.viewer?.login === owner && isId(d.viewer.id) && d.viewer.id === d.user?.id &&
      d.user.projectV2?.number === 1 && isId(d.user.projectV2.id) &&
      d.repository?.databaseId === databaseId && d.repository.nameWithOwner === repo &&
      d.repository.isPrivate === false && isId(d.repository.id))) throw new ScopeMismatch();
    viewer ??= d.viewer.id;
    project ??= d.user.projectV2.id;
    repository ??= d.repository.id;
    if (d.viewer.id !== viewer || d.user.projectV2.id !== project || d.repository.id !== repository)
      throw new ScopeMismatch();
    if (response.errors) {
      // A failure confined to Checks is eligible for operation-specific
      // fallback. Identity, item or field errors invalidate the whole grant.
      if (query.includes(' commits:') && Array.isArray(response.errors) && response.errors.length &&
          response.errors.every((e:any)=>e.path?.[0] === 'commits' && e.path?.includes('checkSuites')))
        throw Error('Incomplete suite');
      throw new ScopeMismatch();
    }
    return d;
  };
  const all = new Map<string,any>();
  const pending = new Map<string,any>();
  function add(raw: any) {
    check(raw?.__typename === 'Issue' && isId(raw.id) && raw.repository?.id === repository &&
      raw.repository.databaseId === databaseId && raw.projectItems?.pageInfo?.hasNextPage === false &&
      Array.isArray(raw.projectItems.nodes));
    const { id, number, title, state, stateReason: reason, createdAt, updatedAt, closedAt } = raw;
    const matches = raw.projectItems.nodes.filter((entry:any) => entry.project.id === project);
    check(matches.length <= 1);
    const item = matches[0]?.id;
    check(!matches.length || isId(item));
    if (all.has(id)) {
      const prev = all.get(id);
      check(prev.updatedAt === updatedAt && prev.number === number && prev.item === item);
      return prev;
    }
    const issue = { id, number, title, state, reason, createdAt, updatedAt, closedAt, item, children: [] as any[] };
    if (item) {
      check(!pending.has(item));
      pending.set(item, issue);
    }
    all.set(id, issue);
    return issue;
  }
  const first = await request(inventory, { after: null });
  check(first.catalog?.projectV2?.id === project && first.catalog.projectV2.fields?.pageInfo?.hasNextPage === false);
  const definitions = names.map((field,i) => {
    const list = first.catalog.projectV2.fields.nodes.filter((entry:any) => entry.name === field);
    check(list.length === 1 && isId(list[0].id) && list[0].dataType === (i < 4 ? 'DATE' : 'SINGLE_SELECT'));
    return list[0].id;
  });
  check(new Set(definitions).size === names.length);
  const { issues, root, pullRequests } = first.records;
  let page = first, count = 0;
  const visited = new Set();
  for (;;) {
    const current = page.records.issues;
    check(page.records.id === repository && current.totalCount === issues.totalCount &&
      Number.isSafeInteger(current.totalCount) && current.totalCount <= 100 && Array.isArray(current.nodes));
    for (const row of current.nodes) {
      check(row?.state === 'OPEN' && !all.has(row.id));
      add(row);
      count++;
    }
    if (current.pageInfo?.hasNextPage === false) break;
    const cursor = current.pageInfo?.endCursor;
    check(typeof cursor === 'string' && cursor.length > 0 && cursor.length <= 256 && !visited.has(cursor) && visited.size < 1);
    visited.add(cursor);
    page = await request(inventory, { after: cursor });
  }
  check(count === issues.totalCount && root?.number === 2);
  const parent = add(root);
  check(root.subIssues?.pageInfo?.hasNextPage === false && root.subIssues.nodes.length === root.subIssues.totalCount);
  for (const row of root.subIssues.nodes) {
    const child = add(row);
    parent.children.push({ id: child.id, number: child.number });
  }
  // A disappearing open Issue is not evidence of completion. Verify only
  // prior identities that are still listed in this repository's closed set.
  // Never interpolate a locator from the host into an outbound query.
  const pendingClosed = new Set(tracked.filter(id=>!all.has(id)));
  if (pendingClosed.size) {
    const ids = first.records.recentClosed.nodes.filter((r:any) =>
      isId(r.id) && r.number !== 10 && pendingClosed.has(r.id)).map((r:any)=>r.id);
    check(ids.length === pendingClosed.size);
    for (let pos=0; pos<ids.length; pos+=20) {
      const batch = ids.slice(pos,pos+20);
      const d = await request(`query($ids:[ID!]!) { ${scope}
        nodes(ids:$ids) { ... on Issue { ${issueFields} } }
      }`, { ids:batch });
      check(Array.isArray(d.nodes) && d.nodes.length === batch.length);
      for (const [i,item] of d.nodes.entries()) {
        check(item?.id === batch[i] && item.state === 'CLOSED');
        add(item);
      }
    }
  }
  check(Number.isSafeInteger(pullRequests.totalCount) && pullRequests.nodes.length === Math.min(pullRequests.totalCount, 12));
  const pulls = pullRequests.nodes.map((p:any) => {
    check(isId(p?.id) && typeof p.body === 'string' && p.body.length <= 65536);
    // Refs is evidence of a reference only. Ignore ordinary mentions, quoted
    // text, foreign repositories and code examples.
    const firstLine = p.body.trimStart().split(/\r?\n/,1)[0];
    const refs = new Set<number>();
    for (const match of firstLine.matchAll(/(?:^|[·,;])\s*Refs\s+#([1-9][0-9]{0,8})(?=\s*(?:[·,;]|$))/gi))
      refs.add(Number(match[1]));
    return { id:p.id, number:p.number, title:p.title, state:p.state, draft:p.isDraft, head:p.headRefOid,
      merge:p.mergedAt ? p.mergeCommit?.oid : null, mergedAt:p.mergedAt, updatedAt:p.updatedAt, refs:[...refs] };
  });
  async function verifyScope() {
    // Fetch private values only for nodes already joined to this project and
    // repository. Recheck content, viewer, fields and issue version in each batch.
    const ids = [...pending.keys()];
    for (let pos=0; pos<ids.length; pos+=20) {
      const batch = ids.slice(pos,pos+20);
      const d = await request(fields, { ids:batch });
      check(Array.isArray(d.nodes) && d.nodes.length === batch.length);
      for (const [i,item] of d.nodes.entries()) {
        const row = pending.get(batch[i]);
        check(item?.id === batch[i] && item.project?.id === project && item.content?.__typename === 'Issue' &&
          item.content.repository?.id === repository && item.content.repository.databaseId === databaseId &&
          item.content.id === row.id && item.content.number === row.number && item.content.updatedAt === row.updatedAt &&
          typeof item.isArchived === 'boolean');
        const values = names.map((name,j) => {
          const v = item['f'+j];
          check(v === null || (v?.field?.id === definitions[j] &&
            (j < 4 ? v.__typename === 'ProjectV2ItemFieldDateValue' && typeof v.date === 'string' :
              v.__typename === 'ProjectV2ItemFieldSingleSelectValue' && isId(v.optionId) && typeof v.name === 'string')));
          return [name, { field:definitions[j], value:v === null ? null : j < 4 ? v.date : v.name,
            ...(v && j >= 4 ? { option:v.optionId } : {}) }];
        });
        row.project = { id:item.id, archived:item.isArchived, fields:Object.fromEntries(values) };
      }
    }
    const selected = [...all.values(), ...pulls];
    for (let pos=0; pos<selected.length; pos+=50) {
      const batch = selected.slice(pos,pos+50);
      const d = await request(verify, { ids:batch.map(entry=>entry.id) });
      check(Array.isArray(d.nodes) && d.nodes.length === batch.length);
      for (const [i,item] of d.nodes.entries()) {
        const row = batch[i];
        check(item?.id === row.id && item?.number === row.number && item?.repository?.id === repository &&
          item.updatedAt === row.updatedAt && (row.head ? item.__typename === 'PullRequest' && item.headRefOid === row.head &&
            (!row.merge || row.merge === item.mergeCommit?.oid) : item.__typename === 'Issue'));
      }
    }
  }
  const result = () => ({ repo, databaseId, openTotal:count, pullsTotal:pullRequests.totalCount,
    issues:[...all.values()].map(({ item, ...rest })=>rest), pulls });
  const runs:any[] = [];
  const shas = new Set<string>(pulls.flatMap((p:any) => p.merge ? [p.head,p.merge] : [p.head]));
  await verifyScope();
  baseline?.({ ...result(), runs:[], pending:true, missingRuns:[...shas] });
  const missingRuns = [];
  const keys = [...shas];
  for (const sha of keys) check(/^[0-9a-f]{40}$/.test(sha));
  const verified = new Set<string>();
  // A named alias per pinned commit, never a repository or URL supplied by
  // source text. The suite conclusion is recorded as such. Unsupported or
  // incomplete suites require an independent read of that exact SHA.
  if (keys.length) {
    const vars = keys.map((_,i)=>'$s'+i+':GitObjectID!').join(',');
    const selections = keys.map((_,i)=>'c'+i+':object(oid:$s'+i+') { ... on Commit { oid '+
      'checkSuites(first:50) { totalCount pageInfo { hasNextPage } nodes { repository { databaseId } '+
      'status conclusion workflowRun { resourcePath event runAttempt updatedAt workflow { databaseId name } } } } } }').join(' ');
    try {
      const response = await request('query('+vars+') { '+scope+
        ' commits:repository(owner:"LordVenatagon",name:"dsh-worknerve") { id '+selections+' } }',
        Object.fromEntries(keys.map((sha,i)=>['s'+i,sha])));
      check(response.commits?.id === repository);
      for (const [i,sha] of keys.entries()) {
        try {
          const commit = response.commits['c'+i];
          const suites = commit?.checkSuites;
          check(commit?.oid === sha && suites?.pageInfo?.hasNextPage === false && Array.isArray(suites.nodes) &&
            suites.nodes.length > 0 && suites.nodes.length === suites.totalCount && suites.nodes.length <= 50);
          const batch = suites.nodes.map((suite:any) => {
            const run = suite?.workflowRun;
            const match = /^\/LordVenatagon\/dsh-worknerve\/actions\/runs\/([1-9][0-9]*)$/.exec(run?.resourcePath);
            check(match && suite.repository?.databaseId === databaseId && suite.status === 'COMPLETED' &&
              typeof suite.conclusion === 'string' && run.workflow?.databaseId && run.runAttempt > 0);
            return { id:Number(match[1]),workflow:run.workflow.databaseId,attempt:run.runAttempt,name:run.workflow.name,sha,
              event:run.event,status:'completed',conclusion:suite.conclusion.toLowerCase(),updatedAt:run.updatedAt,source:'suite' };
          });
          check(new Set(batch.map((r:any)=>r.id)).size === batch.length);
          runs.push(...batch);
          verified.add(sha);
        } catch { /* narrow REST fallback below */ }
      }
    } catch (error) {
      if (error instanceof ScopeMismatch) throw error;
      signal.throwIfAborted();
    }
  }
  let failures = 0;
  for (const sha of shas) {
    if (verified.has(sha)) continue;
    check(/^[0-9a-f]{40}$/.test(sha));
    if (failures >= 2) { missingRuns.push(sha); continue; }
    const batch = [];
    try {
      let total = -1, seen = 0;
      for (let pageNumber = 1; pageNumber <= 2; pageNumber++) {
        signal.throwIfAborted();
        const response = await read({ sha, page:pageNumber }, signal);
        check(Number.isSafeInteger(response?.total_count) && response.total_count >= 0 && response.total_count <= 200 &&
          Array.isArray(response.workflow_runs) && response.workflow_runs.length <= 100);
        if (total < 0) total = response.total_count;
        check(total === response.total_count);
        for (const r of response.workflow_runs) {
          check(r?.repository?.id === databaseId && r.head_sha === sha);
          batch.push({ id:r.id, workflow:r.workflow_id, attempt:r.run_attempt, name:r.name, sha,
            event:r.event, status:r.status, conclusion:r.conclusion, updatedAt:r.updated_at,source:'run' });
          seen++;
        }
        if (seen === total) break;
        check(response.workflow_runs.length === 100);
      }
      check(seen === total);
      check(new Set(batch.map(r=>r.id)).size === batch.length);
      runs.push(...batch);
      failures = 0;
    } catch {
      signal.throwIfAborted();
      failures++;
      missingRuns.push(sha);
    }
  }
  await verifyScope();
  return { ...result(), runs, missingRuns, pending:false };
}
