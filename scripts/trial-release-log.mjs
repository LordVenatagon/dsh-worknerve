// The publisher owns its raw records, workflow and opaque page tokens.
// No product imports, database handle, candidate or workspace snapshot.
import { createServer } from 'node:http';

const editions = {
  7: { before: '2026-12-18', after: '2026-12-20', time: '2026-12-15T02:30:00Z',
    captured: '2026-12-15T02:30:05Z', reason: '联调窗口后移，发布清单改到 20 日' },
  8: { before: '2026-12-20', after: '2026-12-22', time: '2026-12-15T06:45:00Z',
    captured: '2026-12-15T06:45:05Z', reason: '增加回退演练，发布清单改到 22 日' }
};

export function trialReleasePages(tenant, sequence) {
  if (!['orchid', 'cedar'].includes(tenant)) throw Error('Unknown trial organization');
  const { before, after, time, captured, reason } = editions[sequence];
  const direct = tenant === 'orchid';
  const ticket = 'R-101', field = direct ? 'plannedDate' : 'shipOn';
  const edit = 'CHANGE-' + sequence;
  const rows = [
    direct
      ? { kind: 'case', ticket, process: 'direct', state: 30, plannedDate: after, shipOn: null }
      : { kind: 'case', ticket, process: 'review', state: 70, plannedDate: '2026-12-19', shipOn: after },
    { kind: 'edit', ticket, id: edit, field, before, after },
    { kind: 'audit', ticket, id: (direct ? 'ORCHID-' : 'CEDAR-') + sequence, edit, sequence, field, before, after,
      action: direct ? 'published' : 'ratified', time, reason }
  ];
  const tokens = [null, 'part-b-' + sequence, 'part-c-' + sequence, null];
  return rows.map((record, offset) => ({
    api: 'change-desk/1', tenant, project: direct ? 'rollout' : 'gated', account: tenant + '-reader', ticket,
    captured, sequence, snapshot: 'snapshot-' + sequence, cursor: tokens[offset], next: tokens[offset + 1],
    offset, total: rows.length, records: [record]
  }));
}

// Separate upstream history for #150. Same schema and workflow, but the
// acceptance environment and the release calendar have different owners.
export function trialReviewPages(sequence) {
  const pages = trialReleasePages('cedar', sequence);
  const [card, edit, audit] = pages.flatMap(page => page.records);
  if (sequence === 7) {
    card.plannedDate = '2026-12-18';
    audit.reason = '验收环境调整，正式发布时间不变';
  } else {
    card.shipOn = '2026-12-20';
    card.plannedDate = '2026-12-22';
    edit.field = audit.field = 'plannedDate';
    edit.before = audit.before = '2026-12-18';
  }
  return pages;
}

export async function startTrialReleaseLog(tenant, member, review = false, published) {
  if (review && (tenant !== 'cedar' || !member)) throw Error('Personal Cedar trial required');
  const changes = [7, 8].map(sequence => review ? trialReviewPages(sequence) : trialReleasePages(tenant, sequence));
  if (member !== undefined) {
    if (tenant !== 'cedar' || !['zhou', 'lin'].includes(member)) throw Error('Unknown Cedar member');
    for (const page of changes.flat()) page.account = 'cedar-' + member;
  }
  return publish(tenant, () => changes, review && published);
}

// Read the simulated enterprise's own publications on the first authorized
// request. There is no access to Builder samples, expected dates or rules.
export function startHandoffReleaseLog({ tenant, project, account, source }) {
  return publish(tenant, () => {
    const data = source();
    if (data.tenant !== tenant || data.project !== project || !Array.isArray(data.accounts) ||
        !data.accounts.includes(account) || data.editions.length !== 2) return;
    return data.editions.map(({ sequence, snapshot, captured, records }) => records.map((record, offset) => ({
      api: 'change-desk/1', tenant, project, account, ticket: 'R-101', sequence, snapshot, captured,
      cursor: offset ? 'page-' + offset : null, next: offset + 1 === records.length ? null : 'page-' + (offset + 1),
      offset, total: records.length, records: [record]
    })));
  });
}

async function publish(tenant, load, published) {
  const elapsedAt = [0, 12000, 27000];
  let changes;
  let start;
  // The simulated publisher keeps its own release history. Re-reading
  // earlier pages must not rewind editions it already served before exit.
  let through = published ? published.through - 6 : 0;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const since = url.searchParams.get('since');
    if (req.method !== 'GET' || url.pathname !== '/change-desk/' + tenant + '/R-101/audit' ||
        !['6', '7', '8'].includes(since)) return res.writeHead(400).end();
    const index = Number(since) - 6;
    try { changes ??= load(); }
    catch { return res.writeHead(503).end(); }
    if (!changes) return res.writeHead(403).end();
    start ??= performance.now() - elapsedAt[Math.max(index, through)];
    if (!changes[index] || performance.now() - start < elapsedAt[index + 1]) return res.writeHead(204).end();
    const record = changes[index].find(page => page.cursor === url.searchParams.get('cursor'));
    if (!record) return res.writeHead(400).end();
    if (published && index + 1 > through) {
      try { published.mark(record.sequence); }
      catch { return res.writeHead(503).end(); }
      through = index + 1;
    }
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(record));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    audit: { operation: 'release.audit.read', tenant, port: server.address().port },
    close() { server.close(); server.closeAllConnections(); }
  };
}

// Export raw synthetic pages for offline engineering without starting HTTP.
if (import.meta.main) {
  const [tenant, ...sequences] = process.argv.slice(2);
  if (!['orchid', 'cedar'].includes(tenant) || !sequences.length || sequences.some(v => v !== '7' && v !== '8')) {
    console.error('node scripts/trial-release-log.mjs orchid|cedar 7|8 [7|8]');
    process.exitCode = 2;
  } else {
    console.log(JSON.stringify(sequences.map(sequence => trialReleasePages(tenant, Number(sequence)))));
  }
}
