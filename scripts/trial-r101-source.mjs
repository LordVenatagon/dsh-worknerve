// Independent loopback publisher for the opt-in installed DSH trial.
// This process owns the dates and evidence. It has no database/view handle.
import { createServer } from 'node:http';
import { createBuiltinSyntheticRequirementsSource } from '@worknerve/dsh-plugin/backend';

export function trialReadings() {
  return [
    { revision: 7, date: '2026-12-20', occurredAt: '2026-12-15T02:30:00Z',
      basis: { id: 'TRIAL-101-7', label: '联调窗口后移，发布清单改到 20 日', observedAt: '2026-12-15T02:30:05Z',
        source: 'synthetic-release-desk', version: 7 } },
    { revision: 8, date: '2026-12-22', occurredAt: '2026-12-15T06:45:00Z',
      basis: { id: 'TRIAL-101-8', label: '增加回退演练，发布清单改到 22 日', observedAt: '2026-12-15T06:45:05Z',
        source: 'synthetic-release-desk', version: 8 } },
    { revision: 9, date: '2026-12-22', occurredAt: '2026-12-15T07:20:00Z',
      basis: { id: 'TRIAL-101-9', label: '设计修订记录 · 已补入快照编号和恢复校验结果两项必填依据',
        observedAt: '2026-12-15T07:20:05Z', source: 'synthetic-document-desk', version: 9 },
      delivery: { kind: 'revision', taskId: 'T-101-1-1', documentId: 'DOC-101-DESIGN-R3', version: 'v1.3',
        replaces: 'DOC-101-DESIGN', previousVersion: 'v1.2', eventId: 'REVISION-101-9',
        summary: '提交发布检查清单 v1.3，补充回退演练的证据要求',
        text: [
          '本次修订补充了回退演练的证据要求。进入复核前需附最近一次快照编号和恢复校验结果。',
          '每个候选版本生成一份检查清单，按构建、配置、回退演练分组。每项记录检查人、结果和证据。缺少依据时保留“待核实”，不计入通过数。',
          '同一版本重复提交只更新对应的检查项。切换候选版本后保留上版记录，新版重新核验。',
          '进入验证阶段前汇总未通过项。复核人可以从每一项回到原始证据。清单通过不代表发布已批准。'
        ].join('\n\n') } },
    { revision: 10, date: '2026-12-22', occurredAt: '2026-12-15T07:45:00Z',
      basis: { id: 'TRIAL-101-10', label: '清单字段核对记录 · 缺少快照编号时保持待核实，回退演练仍需联调',
        observedAt: '2026-12-15T07:45:05Z', source: 'synthetic-release-desk', version: 10 },
      delivery: { kind: 'implementation-completed', taskId: 'T-101-2-1', documentId: 'DOC-101-DESIGN-R3',
        version: 'v1.3', eventId: 'IMPLEMENTED-101-10', summary: '按 v1.3 完成发布检查清单实现' } }
  ].map(({ delivery, ...update }) => {
    const reader = createBuiltinSyntheticRequirementsSource(update);
    if (!delivery) return reader;
    return { ...reader, async readPage(page) {
      const result = await reader.readPage(page);
      return result.status === 'ok' ? { ...result, body: { ...result.body, delivery } } : result;
    } };
  });
}

export async function startTrialSource({ rollover = false } = {}) {
  const path = '/requirements/trial-r101';
  const updates = trialReadings();
  const elapsedAt = [0, 12000, 27000, 42000, 57000];
  let started;
  const server = createServer(async (req, res) => {
    if (!req.url?.startsWith(path + '?')) return res.writeHead(400).end();
    const url = new URL(req.url, 'http://127.0.0.1');
    const page = Number(url.searchParams.get('page'));
    const after = Number(url.searchParams.get('after'));
    if (req.method !== 'GET' || url.pathname !== path || ![1, 2].includes(page) || ![6, 7, 8, 9, 10].includes(after))
      return res.writeHead(400).end();
    // Start the clock on the first authorized read, not on DSH startup.
    // A restarted host asks for the first revision it has not committed.
    started ??= performance.now() - elapsedAt[after - 6];
    const elapsed = performance.now() - started;
    const source = updates[after - 6];
    // The clock-only exercise deliberately holds its last source basis.
    if (!source || (rollover && after >= 8) || elapsed < elapsedAt[after - 5]) return res.writeHead(204).end();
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
