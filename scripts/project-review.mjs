import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repository } from './engineering-snapshot.mjs';

// Keep public issue bodies, diffs and comments out of the coordination report.
function github(path, fields, pages = false) {
  const args = ['api', '--method', 'GET', 'repos/' + repository + path];
  if (pages) args.push('--paginate');
  args.push('--jq', pages ? '(' + fields + ') | @json' : fields);
  const data = execFileSync('gh', args, {
    encoding: 'utf8', timeout: 45000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 8 * 1024 * 1024,
  });
  if (!pages) return JSON.parse(data);
  // gh emits the encoded page arrays as separate lines; even an empty page emits [].
  const decoded = data.trim().split(/\r?\n/).map(line => JSON.parse(line));
  if (decoded.some(page => !Array.isArray(page))) {
    throw new Error('Invalid paginated GitHub response');
  }
  return decoded.flat();
}

const byNumber = (a, b) => a.number - b.number;
const sha = value => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);

function validateItems(items, valid) {
  if (!Array.isArray(items) || !items.every(valid)) throw new Error('Invalid GitHub list response');
  return items;
}

function numbered(items, valid) {
  validateItems(items, item => Number.isSafeInteger(item?.number) && item.number > 0 && valid(item));
  if (new Set(items.map(item => item.number)).size !== items.length) throw new Error('Repeated GitHub item');
  return [...items].sort(byNumber);
}

// One metadata read. Only a full inventory requests assignees.
function readSnapshot(full = false) {
  const [owner, name] = repository.split('/');
  const query = `query($owner: String!, $name: String!) {
    repository(owner: $owner, name: $name) {
      ref(qualifiedName: "refs/heads/main") { target { oid } }
      issues(states: OPEN, first: 100) {
        totalCount pageInfo { hasNextPage } nodes {
          number updatedAt
          ${full ? 'assignees(first: 10) { totalCount pageInfo { hasNextPage } nodes { login } }' : ''}
        }
      }
      pullRequests(states: OPEN, first: 100) {
        totalCount pageInfo { hasNextPage }
        nodes { number updatedAt baseRefName baseRefOid headRefOid isDraft }
      }
    }
  }`;
  return JSON.parse(execFileSync('gh', ['api', 'graphql', '-f', 'query=' + query,
    '-f', 'owner=' + owner, '-f', 'name=' + name], {
    encoding: 'utf8', timeout: 45000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  }));
}

export function projectBrief(read = readSnapshot) {
  const { commit, issues, pulls } = metadata(read(), false);
  return { repository, commit, observation: 'signals_only', issues, pulls };
}

function metadata(response, full) {
  const repo = response?.data?.repository;
  const commit = repo?.ref?.target?.oid;
  if (response?.errors || !sha(commit)) throw new Error('Invalid GitHub snapshot');
  function page(connection, valid) {
    if (!Array.isArray(connection?.nodes) || connection.pageInfo?.hasNextPage !== false ||
        connection.totalCount > 100 ||
        connection.totalCount !== connection.nodes?.length) {
      throw new Error('Incomplete GitHub snapshot');
    }
    return numbered(connection.nodes, item => {
      const time = item.updatedAt;
      return typeof time === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z$/.test(time) &&
        Number.isFinite(Date.parse(time)) && new Date(time).toISOString().slice(0, 19) === time.slice(0, 19) &&
        valid(item);
    });
  }
  const issues = page(repo.issues, () => true).map(({ number, updatedAt, assignees }) => {
    if (!full) return { number, updatedAt };
    if (assignees?.pageInfo?.hasNextPage !== false || assignees.totalCount !== assignees.nodes?.length) {
      throw new Error('Incomplete GitHub assignees');
    }
    const logins = validateItems(assignees.nodes, user => typeof user?.login === 'string' && user.login.length > 0)
      .map(user => user.login);
    if (new Set(logins).size !== logins.length) throw new Error('Repeated GitHub assignee');
    return { number, assignees: logins };
  });
  const pulls = page(repo.pullRequests, item => sha(item.headRefOid) && sha(item.baseRefOid) &&
    typeof item.baseRefName === 'string' && item.baseRefName.length > 0 && typeof item.isDraft === 'boolean')
    .map(({ number, updatedAt, baseRefName: base, baseRefOid: baseSha, headRefOid: head, isDraft: draft }) =>
      (full ? { number, draft, base, baseSha, head } : { number, updatedAt, base, baseSha, head, draft }));
  return { commit, issues, pulls };
}

function openPulls(read) {
  return numbered(read('/pulls?state=open&per_page=100',
    'map({number, draft, base: .base.ref, baseSha: .base.sha, head: .head.sha})', true),
  item => typeof item.draft === 'boolean' && typeof item.base === 'string' &&
    item.base.length > 0 && sha(item.baseSha) && sha(item.head));
}

function openIssues(read) {
  return numbered(read('/issues?state=open&per_page=100',
    'map(select(.pull_request == null) | {number, assignees: (.assignees | map(.login))})', true),
  item => Array.isArray(item.assignees) && item.assignees.every(login => typeof login === 'string' && login.length > 0));
}

// Bracket the file reads with two fresh inventories. A paginated REST
// inventory is still available for large queues and REST-only clients.
function inventory(read, snapshot, final) {
  if (snapshot) {
    let response;
    try { response = snapshot(true); } catch {
      // Transport failure: repeat the entire inventory via REST, never reuse old data.
    }
    if (response !== undefined) {
      const repo = response?.data?.repository;
      const overflow = !response?.errors && (repo?.issues?.totalCount > 100 ||
        repo?.pullRequests?.totalCount > 100 ||
        repo?.issues?.nodes?.some(issue => issue?.assignees?.totalCount > 10));
      if (!overflow) return metadata(response, true);
    }
  }
  const main = () => {
    const commit = read('/branches/main', '{sha: .commit.sha}')?.sha;
    if (!sha(commit)) throw new Error('Invalid main commit');
    return commit;
  };
  const before = final ? null : main();
  const issues = openIssues(read);
  const pulls = openPulls(read);
  return { commit: before ?? main(), issues, pulls };
}

export function projectReview(read = github, snapshot = read === github ? readSnapshot : null) {
  const { commit, issues, pulls } = inventory(read, snapshot, false);
  const paths = new Map();
  const incomplete = [];
  for (const pull of pulls) {
    try {
      const files = validateItems(read('/pulls/' + pull.number + '/files?per_page=100',
        'map({filename, previous_filename})', true),
      file => typeof file?.filename === 'string' && file.filename.length > 0 &&
        (file.previous_filename == null ||
          (typeof file.previous_filename === 'string' && file.previous_filename.length > 0)));
      // GitHub caps the file list at 3,000, even with pagination.
      if (!files.length || files.length >= 3000 ||
          new Set(files.map(file => file.filename)).size !== files.length) incomplete.push(pull.number);
      for (const file of files) {
        for (const path of [file.filename, file.previous_filename].filter(Boolean)) {
          if (!paths.has(path)) paths.set(path, new Set());
          paths.get(path).add(pull.number);
        }
      }
    } catch {
      incomplete.push(pull.number);
    }
  }
  const { commit: finalCommit, issues: finalIssues, pulls: finalPulls } = inventory(read, snapshot, true);
  const changed = JSON.stringify(issues) !== JSON.stringify(finalIssues) ||
    JSON.stringify(pulls) !== JSON.stringify(finalPulls) || commit !== finalCommit;
  const overlaps = [...paths].filter(([, owners]) => owners.size > 1)
    .map(([path, numbers]) => ({ path, pulls: [...numbers] }));
  return {
    repository, commit, issues, pulls, overlaps, incomplete,
    observation: changed ? 'changed_during_read' : incomplete.length ? 'partial' : 'observed',
    // A shortcut for product work, never a task assignment or a verdict.
    firstScenario: 'pnpm project:trace ' + commit + ' R-101',
    next: [
      ...(changed || incomplete.length ? ['refresh_evidence'] : []),
      ...(overlaps.length ? ['coordinate_shared_paths'] : []),
      ...(pulls.some(pull => pull.base === 'main' && pull.baseSha !== commit)
        ? ['recheck_pr_base_against_main'] : []),
      'trace_business_flow_to_dsh',
      'trace_design_to_tasks_and_consumers',
      ...(pulls.length ? ['check_existing_delivery_and_dependencies'] : []),
      ...(issues.length ? ['verify_scope_owner_and_current_attempt'] : []),
      'compare_outcomes_with_independent_evidence',
    ],
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const brief = process.argv.slice(2).includes('--brief');
  try {
    const report = brief ? projectBrief() : projectReview();
    console.log(JSON.stringify(report, null, process.argv.slice(2).includes('--pretty') ? 2 : 0));
    if (!brief && report.observation !== 'observed') process.exitCode = 2;
  } catch {
    if (brief) console.error('Brief unavailable or incomplete. Run pnpm project:review and verify outstanding decisions separately.');
    console.error('Project evidence unavailable. Check GitHub CLI access and retry before relying on this inventory.');
    process.exitCode = 1;
  }
}
