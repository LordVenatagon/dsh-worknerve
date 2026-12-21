// Only the public synthetic runs below enter the Pages artifact. Never open an
// installed DSH profile, a repository connection or an existing database.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { build } from 'esbuild';
import {
  buildBuiltinNextGenRevision, buildR101SourceBaseline, createNextGenWorkspaceRuntime,
  readRequirementReadUnit
} from '@worknerve/dsh-plugin/backend';
import { createBuiltinCalendarSource } from '../../packages/dsh-plugin/src/backend/nextgen-calendar.ts';
import { trialReadings } from '../trial-r101-source.mjs';

const output = resolve(process.argv[2] ?? 'dist/pages');
await mkdir(output, { recursive: true });
assert.deepEqual(await readdir(output), [], `Use an empty Pages output directory: ${output}`);

// Advance the same source independently of the session. The second accepted
// read sees both updates. A third read at the same version has no new changes.
function readSession(session, turn, snapshot) {
  const run = session.begin(turn, turn, 1, snapshot.observedAt);
  const read = run.prepare();
  assert.equal(read.facts.version, snapshot.version);
  assert.ok(read.commit());
  assert.ok(run.end('completed'));
  const { changeState, changes, currentPlan } = read.facts;
  return { changeState, changes, currentPlan };
}

async function capture(dir, scenario) {
  const schedule = scenario === 'schedule';
  const calendar = await createBuiltinCalendarSource(scenario);
  const runtime = createNextGenWorkspaceRuntime({
    databasePath: join(dir, scenario + '.sqlite'), calendar: calendar.subscription,
    ...(schedule && { r101Stream: 'pages' })
  });
  try {
    await runtime.calendarReady();
    const view = runtime.openView('A');
    const query = () => {
      const result = view.query({ kind: 'workspace' });
      assert.equal(result.status, 'ok');
      assert.equal(result.snapshot.workCalendar.state, 'current');
      return result.snapshot;
    };
    const frames = [], reads = [];
    const sources = schedule ? trialReadings().slice(0, 2) : [];
    let session;
    for (let version = 1; version <= (schedule ? sources.length + 1 : 4); version++) {
      if (schedule && version > 1) {
        assert.equal(await runtime.receiveR101(() => readRequirementReadUnit(sources[version - 2])), 'ok');
      } else {
        const source = schedule ? buildR101SourceBaseline() : buildBuiltinNextGenRevision(version);
        assert.equal((await runtime.ingest(source, { expectedEpoch: 1 })).status, 'ok');
      }
      const snapshot = query();
      assert.equal(snapshot.version, version);
      assert.equal(snapshot.stats.requirements, 22);
      if (schedule && version === 1) {
        session = runtime.openSession({ namespace: 'pages', workspaceId: 'demo', sessionId: 'trial', createdAt: 1 });
        const target = { kind: 'requirement', id: 'R-101', requirementId: 'R-101' };
        assert.equal(session.mutate({ action: 'focus', target, revision: 0, requestId: 'start', version }).revision, 1);
        reads.push(readSession(session, 1, snapshot));
      }
      // A static tab acknowledges a local item only. Do not publish opaque
      // runtime receipts, command IDs or timestamps of the build machine.
      const { command, committedAt, unread, ...frame } = snapshot;
      const notices = unread.map(({ kind, id, arrivedIn }) =>
        ({ kind, id, arrivedIn, receipt: JSON.stringify([kind, id, arrivedIn]) }));
      // The store returns receipt order, which differs for every fresh database.
      notices.sort((a, b) => a.receipt < b.receipt ? -1 : a.receipt > b.receipt ? 1 : 0);
      frames.push({ ...frame, unread: notices });
    }
    if (schedule) {
      reads.push(readSession(session, 2, query()), readSession(session, 3, query()));
      assert.deepEqual(reads.map(r => r.changeState), ['initial', 'new', 'none']);
      assert.deepEqual(reads[1].changes.map(c => c.basis.id), ['TRIAL-101-7', 'TRIAL-101-8']);
    }
    await calendar.notify();
    const nextCalendar = query().workCalendar;
    assert.equal(nextCalendar.revision, 2);
    return { frames, reads, nextCalendar };
  } finally {
    runtime.close();
  }
}

const dir = await mkdtemp(join(tmpdir(), 'worknerve-pages-'));
let data;
try {
  data = { portfolio: await capture(dir, 'demo'), schedule: await capture(dir, 'schedule') };
} finally {
  await rm(dir, { recursive: true, force: true, maxRetries: 4 });
}

// One self-contained document works at the project subpath, in a local
// preview and offline. Only this exact bundle may execute. No API fallback.
const { outputFiles: [bundle] } = await build({
  absWorkingDir: import.meta.dirname, entryPoints: ['demo.jsx'], write: false,
  bundle: true, platform: 'browser', target: 'es2022', minify: true,
  legalComments: 'inline', charset: 'utf8', define: { 'process.env.NODE_ENV': '"production"' }
});
const script = bundle.text.trim();
assert.doesNotMatch(script, /<\/script/i);
const hash = createHash('sha256').update(script).digest('base64');
const read = file => readFile(join(import.meta.dirname, file), 'utf8');
const require = createRequire(import.meta.url);
const license = await readFile(join(dirname(require.resolve('react/package.json')), 'LICENSE'), 'utf8');
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>DSH WorkNerve · 共享日历与业务地图</title>
<meta name="description" content="在 WorkNerve 里核对需求改期，追踪迁移测试的失败与复测，查看发布前还缺哪些依据。全部使用合成数据。">
<link rel="icon" href="data:,">
<style>${await read('demo.css')}</style>
</head>
<body>
<div id="demo"><noscript>请启用 JavaScript 以操作 WorkNerve 业务地图。</noscript></div>
<script type="application/json" id="runs">${JSON.stringify(data).replaceAll('<', '\\u003c')}</script>
<script>${script}</script>
<!-- React, React DOM and Scheduler
${license} -->
</body>
</html>`;
await writeFile(join(output, 'index.html'), html, { flag: 'wx' });
console.log(`WorkNerve Pages built from two synthetic workspaces (${Buffer.byteLength(html)} bytes).`);
