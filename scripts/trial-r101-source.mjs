// Independent loopback publisher for the opt-in installed DSH trial.
// This process owns the dates and evidence. It has no database/view handle.
import { createServer } from 'node:http';
import { createBuiltinSyntheticRequirementsSource } from '@worknerve/dsh-plugin/backend';

export async function startTrialSource() {
  const path = '/requirements/trial-r101';
  const updates = [
    { revision: 7, date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z',
      basis: { id: 'TRIAL-101-7', label: '联调窗口后移，发布清单改到 20 日', observedAt: '2026-12-15T02:30:05Z',
        source: 'synthetic-release-desk', version: 7 } },
    { revision: 8, date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z',
      basis: { id: 'TRIAL-101-8', label: '增加回退演练，发布清单改到 22 日', observedAt: '2026-12-15T06:45:05Z',
        source: 'synthetic-release-desk', version: 8 } }
  ].map(createBuiltinSyntheticRequirementsSource);
  let started;
  const server = createServer(async (req, res) => {
    if (!req.url?.startsWith(path + '?')) return res.writeHead(400).end();
    const url = new URL(req.url, 'http://127.0.0.1');
    const page = Number(url.searchParams.get('page'));
    const after = Number(url.searchParams.get('after'));
    if (req.method !== 'GET' || url.pathname !== path || ![1, 2].includes(page) || ![6, 7, 8].includes(after))
      return res.writeHead(400).end();
    // Start the clock on the first authorized read, not on DSH startup.
    // A restarted host asks for the first revision it has not committed.
    started ??= performance.now() - (after === 7 ? 12000 : 0);
    const elapsed = performance.now() - started;
    const source = updates[after - 6];
    if (!source || elapsed < (after === 6 ? 12000 : 27000)) return res.writeHead(204).end();
    const reading = await source.readPage(page);
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(reading.body));
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    url: 'http://127.0.0.1:' + server.address().port + path,
    close() { server.close(); server.closeAllConnections(); }
  };
}
