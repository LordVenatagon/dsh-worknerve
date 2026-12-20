// Fixed read plan for #5. Only the trusted launcher supplies this transport.
// No caller controls a URL, repository, command, GraphQL field or page size.
export type GithubRead = (request: { query: string; variables?: Record<string, unknown> } |
  { sha: string; page: number }, signal: AbortSignal) => Promise<any>;
export const githubReadBudget = Object.freeze({ totalMs:150000, requestMs:20000 });
// Distinguish an invalid reply from a transport with no response to inspect.
export class GithubResponseError extends Error {}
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
const locator = 'id number';
const directoryFields = `totalCount nodes { ${locator} } pageInfo { hasNextPage endCursor }`;
const order = 'orderBy:{field:UPDATED_AT,direction:DESC}';
const catalog = `catalog:user(login:"LordVenatagon") { projectV2(number:1) {
  id fields(first:100) { nodes { ... on ProjectV2FieldCommon { id name dataType } } pageInfo { hasNextPage } }
} }`;
const directory = (history:boolean) => `query { ${scope}
  records:repository(owner:"LordVenatagon", name:"dsh-worknerve") {
    id
    issues(${history ? '' : 'states:OPEN,'}first:100,${order}) { ${directoryFields} }
    ${history ? '' : 'recentClosed:issues(states:CLOSED,first:100,' + order + ') { ' + directoryFields + ' }'}
    root:issue(number:2) { ${locator} subIssues(first:50) { ${directoryFields} } }
    pullRequests(first:${history ? 100 : 12},${order}) { ${directoryFields} }
  }
  ${catalog}
}`;
const details = `query($ids:[ID!]!) { ${scope}
  nodes(ids:$ids) {
    __typename
    ... on Issue { ${issueFields} }
    ... on PullRequest {
      id number title pullState:state isDraft headRefOid mergeCommit { oid } mergedAt updatedAt body
      repository { id databaseId }
    }
  }
}`;
const excluded = new Set([10,21,33]);
type Locator = { id:string; number:number };
function validLocator(entry:any): asserts entry is Locator {
  check(isId(entry?.id) && Number.isSafeInteger(entry.number) && entry.number > 0);
}
function readPull(p:any) {
  check(typeof p.body === 'string' && p.body.length <= 65536);
  // Only the physical first line can declare a direct local reference.
  // Keep numbers untyped until joined to a verified Issue or PullRequest.
  const firstLine = p.body.split(/[\r\n]/,1)[0];
  const refs = new Set<number>();
  // A tab or four leading spaces starts an indented code block. For a
  // normal line stop at the first non-declaration, including quoted text,
  // prose, code or an implicit number. Never resume after another separator.
  if (!/^(?: {4}| {0,3}\t)/.test(firstLine)) {
    for (const part of firstLine.split(/[·,;]/)) {
      const match = /^[ \t]*Refs[ \t]+#([1-9][0-9]{0,8})[ \t]*$/i.exec(part);
      if (!match) break;
      refs.add(Number(match[1]));
    }
  }
  return { id:p.id, number:p.number, title:p.title, state:p.pullState, draft:p.isDraft, head:p.headRefOid,
    merge:p.mergedAt ? p.mergeCommit?.oid : null, mergedAt:p.mergedAt, updatedAt:p.updatedAt, refs:[...refs] };
}
const fields = `items:nodes(ids:$items) {
    ... on ProjectV2Item {
      id isArchived project { id }
      content { __typename ... on Issue { id number updatedAt repository { id databaseId } } }
      ${names.map((key,i) => `f${i}:fieldValueByName(name:"${key}") {
        __typename
        ... on ProjectV2ItemFieldDateValue { date field { ... on ProjectV2FieldCommon { id } } }
        ... on ProjectV2ItemFieldSingleSelectValue { name optionId field { ... on ProjectV2FieldCommon { id } } }
      }`).join('\n')}
    }
  }`;
const verify = `nodes(ids:$ids) {
    __typename
    ... on Issue { id number updatedAt repository { id } }
    ... on PullRequest { id number updatedAt headRefOid mergeCommit { oid } repository { id } }
  }`;

export async function readGithub(read: GithubRead, signal: AbortSignal, tracked: readonly string[] = [],
  baseline?: (value: unknown) => void, history = false) {
  const started = performance.now();
  let viewer: string | undefined, project: string | undefined, repository: string | undefined;
  class ScopeMismatch extends GithubResponseError {}
  const request = async (query: string, variables: Record<string, unknown>, operation = signal) => {
    operation.throwIfAborted();
    const response = await read({ query, variables }, operation);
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
    if (query.includes(' commits:') && d.commits?.id !== repository) throw new ScopeMismatch();
    if (response.errors) {
      // A failure confined to Checks is eligible for operation-specific
      // fallback. Identity, item or field errors invalidate the whole grant.
      if (query.includes(' commits:') && Array.isArray(response.errors) && response.errors.length &&
          response.errors.every((e:any)=>Array.isArray(e?.path) && e.path[0] === 'commits' &&
            typeof e.path[1] === 'string' && /^c[0-9]+$/.test(e.path[1]) && Object.hasOwn(variables,'s'+e.path[1].slice(1)) &&
            e.path[2] === 'checkSuites')) {
        // A partial response may still contain sound evidence for the other
        // aliases. Do not trust even a plausible suite returned with an error.
        const failed = new Set<string>(response.errors.map((e:any)=>e.path[1]));
        if (failed.size === Object.keys(variables).length) throw Error('Incomplete suite batch');
        const commits = { ...d.commits };
        for (const alias of failed) commits[alias] = null;
        return { ...d, commits };
      }
      throw new ScopeMismatch();
    }
    return d;
  };
  // Directory entries are locators only. No title, body, Project association
  // or commit is requested until this repository and the exclusions are known.
  const first = await request(directory(history), {});
  check(first.records?.id === repository && first.catalog?.projectV2?.id === project &&
    first.catalog.projectV2.fields?.pageInfo?.hasNextPage === false);
  const definitions = names.map((field,i) => {
    const list = first.catalog.projectV2.fields.nodes.filter((entry:any) => entry.name === field);
    check(list.length === 1 && isId(list[0].id) && list[0].dataType === (i < 4 ? 'DATE' : 'SINGLE_SELECT'));
    return list[0].id;
  });
  check(new Set(definitions).size === names.length);
  const { issues, recentClosed, root, pullRequests } = first.records;
  check(root?.number === 2);
  const byId = new Map<string,number>(), byNumber = new Map<number,string>();
  function register(entry:Locator) {
    validLocator(entry);
    const { id,number } = entry;
    check((byId.get(id) ?? number) === number && (byNumber.get(number) ?? id) === id);
    byId.set(id,number);
    byNumber.set(number,id);
  }
  register(root);
  async function collect(firstPage:any, limit:number, field?:'issues'|'pullRequests') {
    const rows:Locator[] = [];
    const cursors = new Set<string>();
    const total = firstPage?.totalCount;
    check(Number.isSafeInteger(total) && total >= 0);
    let page = firstPage;
    for (;;) {
      check(page?.totalCount === total && Array.isArray(page.nodes) &&
        page.nodes.length === Math.min(100, limit - rows.length, total - rows.length));
      for (const row of page.nodes) {
        register(row);
        rows.push(row);
      }
      check(page.pageInfo?.hasNextPage === (rows.length < total));
      if (rows.length === total || rows.length === limit) break;
      const after = page.pageInfo.endCursor;
      check(history && field && typeof after === 'string' && after.length > 0 && after.length <= 256 &&
        !cursors.has(after));
      cursors.add(after);
      const response = await request(`query($after:String!) { ${scope}
        more:repository(owner:"LordVenatagon",name:"dsh-worknerve") {
          id ${field}(first:${Math.min(100,limit - rows.length)},after:$after,${order}) { ${directoryFields} }
        }
      }`, { after });
      check(response.more?.id === repository);
      page = response.more[field];
    }
    check(new Set(rows.map(r=>r.id)).size === rows.length);
    return rows;
  }
  const listed = await collect(issues,history ? 200 : 100,'issues');
  const children = await collect(root.subIssues,50);
  check(root.subIssues.totalCount <= 50 && !children.some(c=>c.id === root.id));
  const requests = await collect(pullRequests,history ? 240 : 12,'pullRequests');
  const known = new Map<string,Locator>();
  for (const row of [...listed,root,...children]) known.set(row.id,row);
  // A disappearing open Issue isn't completion. Use only locators confirmed
  // here, never a host-supplied node ID as a request parameter.
  const open = new Set(listed.map(row=>row.id)), closed = new Set<string>();
  if (!history) {
    check(issues.totalCount <= 100);
    for (const row of await collect(recentClosed,100)) {
      check(!open.has(row.id));
      closed.add(row.id);
      if (tracked.includes(row.id)) known.set(row.id,row);
    }
  }
  check(tracked.every(id=>known.has(id)) && requests.every(p=>!known.has(p.id) && !closed.has(p.id)));
  const selected = [...known.values(), ...requests].filter(r=>!excluded.has(r.number));
  check(known.size <= (history ? 251 : 151));
  const all = new Map<string,any>(), pending = new Map<string,any>();
  const pulls:ReturnType<typeof readPull>[] = [];
  // Combine lightweight Issue records with PRs, without increasing the
  // number of full PR bodies sharing the broker's 3 MiB response limit.
  for (let pos=0; pos<selected.length;) {
    const batch:Locator[] = [];
    let bodies = 0;
    while (pos<selected.length && batch.length<80) {
      if (!known.has(selected[pos].id) && ++bodies>32) break;
      batch.push(selected[pos++]);
    }
    const d = await request(details,{ ids:batch.map(row=>row.id) });
    check(Array.isArray(d.nodes) && d.nodes.length === batch.length);
    for (const [i,raw] of d.nodes.entries()) {
      const { id,number } = batch[i];
      check(raw?.id === id && raw.number === number && raw.repository?.id === repository &&
        raw.repository.databaseId === databaseId);
      if (!known.has(id)) {
        check(raw.__typename === 'PullRequest');
        pulls.push(readPull(raw));
        continue;
      }
      check(raw.__typename === 'Issue' && raw.projectItems?.pageInfo?.hasNextPage === false &&
        Array.isArray(raw.projectItems.nodes));
      if (!history) check(raw.state === (open.has(id) ? 'OPEN' : 'CLOSED'));
      const matches = raw.projectItems.nodes.filter((entry:any) => entry.project.id === project);
      check(matches.length <= 1);
      const { title, state, stateReason: reason, createdAt, updatedAt, closedAt } = raw;
      const issue = { id, number, title, state, reason, createdAt, updatedAt, closedAt,
        children:number === 2 ? children.filter(c=>!excluded.has(c.number)).map(({id,number})=>({ id,number })) : [] };
      if (matches.length) {
        const item = matches[0]?.id;
        check(isId(item) && !pending.has(item));
        pending.set(item,issue);
      }
      all.set(id,issue);
    }
  }
  const coverage = { history, issuesTotal:issues.totalCount + (history ? 0 : recentClosed.totalCount),
    excludedIssues:[...known.values()].filter(i=>excluded.has(i.number)).map(i=>i.number).sort(),
    excludedPulls:requests.filter(p=>excluded.has(p.number)).map(p=>p.number).sort() };
  const itemIds = [...pending.keys()];
  const records = [...all.values(), ...pulls];
  const batches = Math.max(Math.ceil(itemIds.length/50),Math.ceil(records.length/100));
  async function verifyScope() {
    // Pair two independent, bounded node lists at each verification point.
    // An empty side requests no fields and does not depend on nodes(ids:[]).
    for (let index=0; index<batches; index++) {
      const items = itemIds.slice(index*50,index*50+50);
      const batch = records.slice(index*100,index*100+100);
      const ids = batch.map(row=>row.id);
      const variables = { ...(items.length ? { items } : {}), ...(ids.length ? { ids } : {}) };
      const declarations = Object.keys(variables).map(k=>'$'+k+':[ID!]!').join(',');
      const d = await request(`query(${declarations}) { ${scope}
        ${items.length ? fields : ''} ${ids.length ? verify : ''}
      }`,variables);
      check(!items.length || Array.isArray(d.items) && d.items.length === items.length);
      for (const [i,id] of items.entries()) {
        const item = d.items[i];
        const row = pending.get(id);
        check(item?.id === id && item.project?.id === project && item.content?.__typename === 'Issue' &&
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
      check(!ids.length || Array.isArray(d.nodes) && d.nodes.length === batch.length);
      for (const [i,row] of batch.entries()) {
        const item = d.nodes[i];
        check(item?.id === row.id && item?.number === row.number && item?.repository?.id === repository &&
          item.updatedAt === row.updatedAt && (row.head ? item.__typename === 'PullRequest' && item.headRefOid === row.head &&
            (!row.merge || row.merge === item.mergeCommit?.oid) : item.__typename === 'Issue'));
      }
    }
  }
  const result = () => ({ repo, databaseId, coverage, pullsTotal:pullRequests.totalCount,
    openTotal:[...all.values()].filter(row=>row.state === 'OPEN').length, issues:[...all.values()], pulls });
  const runs:any[] = [];
  const shas = new Set<string>(pulls.flatMap((p:any) => p.merge ? [p.head,p.merge] : [p.head]));
  const verifying = performance.now();
  await verifyScope();
  const verificationMs = performance.now() - verifying;
  baseline?.({ ...result(), runs:[], pending:true, missingRuns:[...shas] });
  // Always repeat the complete authorization/version check. Reserve two
  // full request timeouts or 150% of the measured first pass, capped by
  // the actual batch count. Reserving every worst-case timeout for larger
  // windows would consume the whole CI window even on a healthy connection.
  const reserve = Math.min(batches * githubReadBudget.requestMs,
    Math.max(2 * githubReadBudget.requestMs,verificationMs * 1.5));
  const cutoff = started + githubReadBudget.totalMs - reserve - 3000;
  const remainingMs = Math.ceil(cutoff - performance.now());
  const checks = remainingMs > 0
    ? AbortSignal.any([signal, AbortSignal.timeout(remainingMs)]) : AbortSignal.abort();
  const available = () => !checks.aborted && performance.now() < cutoff;
  const commits = [...shas];
  for (const sha of commits) check(/^[0-9a-f]{40}$/.test(sha));
  const verified = new Set<string>(), fallback = new Set<string>();
  // A named alias per pinned commit, never a repository or URL supplied by
  // source text. The suite conclusion is recorded as such. Unsupported or
  // incomplete suites require an independent read of that exact SHA.
  async function suitesFor(keys:string[]) {
    const vars = keys.map((_,i)=>'$s'+i+':GitObjectID!').join(',');
    const selections = keys.map((_,i)=>'c'+i+':object(oid:$s'+i+') { ... on Commit { oid '+
      'checkSuites(first:50) { totalCount pageInfo { hasNextPage } nodes { repository { databaseId } '+
      'status conclusion workflowRun { resourcePath event runAttempt updatedAt workflow { databaseId name } } } } } }').join(' ');
    try {
      const response = await request('query('+vars+') { '+scope+
        ' commits:repository(owner:"LordVenatagon",name:"dsh-worknerve") { id '+selections+' } }',
        Object.fromEntries(keys.map((sha,i)=>['s'+i,sha])), checks);
      if (!available() || !keys.some((_,i)=>Object.hasOwn(response.commits,'c'+i))) return false;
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
        } catch { fallback.add(sha); }
      }
      return true;
    } catch (error) {
      if (error instanceof GithubResponseError) throw error;
      signal.throwIfAborted();
      return false;
    }
  }
  // Protect other batches first. A failed request gets at most one retry,
  // never a fan-out into 48 REST lookups. Retries consume the same 24-call
  // recovery budget as exact REST pages. Unverified SHAs remain unknown.
  const retry:string[][] = [];
  let remaining = 24;
  for (let pos=0; pos<commits.length && available(); pos+=48) {
    const keys = commits.slice(pos,pos+48);
    if (!await suitesFor(keys) && retry.length < 2) retry.push(keys);
  }
  for (const keys of retry) {
    if (!available()) break;
    remaining--;
    await suitesFor(keys);
  }
  let failures = 0;
  for (const sha of fallback) {
    if (failures >= 2 || remaining <= 0 || !available()) break;
    const batch = [];
    try {
      let total = -1, seen = 0;
      for (let pageNumber = 1; pageNumber <= 2; pageNumber++) {
        signal.throwIfAborted();
        check(available() && remaining-- > 0);
        const response = await read({ sha, page:pageNumber }, checks);
        signal.throwIfAborted();
        check(available());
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
      verified.add(sha);
      failures = 0;
    } catch {
      signal.throwIfAborted();
      failures++;
    }
  }
  await verifyScope();
  return { ...result(), runs, missingRuns:commits.filter(sha=>!verified.has(sha)), pending:false };
}
