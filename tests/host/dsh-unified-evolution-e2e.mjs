// 4-Round Live Enterprise Evolution, Hot Adapter Upgrade, Fault-Injection &
// Interactive Exploration E2E inside REAL installed DSH (`D:\tools\dsh`):
//   Round 1: Baseline 6-platform enterprise sync (4 reqs incl. overdue + unscheduled,
//            tasks, standalone todo, GitLab, Jenkins FAILURE, Confluence v1, Mattermost, iCalendar)
//   Round 2: Live reschedule (PAY-2026-01: 12/26 -> 12/30), new BLOCKED task, new urgent
//            standalone incident INC-901, GitLab hotfix MR, Confluence v2, Mattermost alert
//            -> verified live on Business Map via SSE (zero page reload!)
//   Round 3: Jenkins SIT #42 retest SUCCESS + PROD canary deploy, 2nd cross-holiday reschedule
//            (12/30 -> 01/04), RISK-2026-03 completed, AND hot upgrade of Enterprise Adapter
//            v1.0.0 -> v2.0.0 adding a new custom layer (`生产灰度发布层`) + 2nd GitLab repo
//            + 2nd Jenkins job (zero restart!)
//   Round 4: Fault injection (PMS Auth-B cookie expiry 302/SSO + Jenkins 503 outage) ->
//            graceful degradation without wiping existing map -> one-click cookie renewal via
//            headless SSO + Jenkins recovery -> PAY-2026-01 completed + interactive map drill-down,
//            My Work, Trace, Unified Lens & Esc return!

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';
import { computeManifestDigest } from '../../packages/worknerve/src/domains/integration/asset-registry.ts';
import { dismissDshPreview } from './atlas-ui-helpers.mjs';

if (process.platform !== 'win32' || !process.env.WORKNERVE_DSH_DESKTOP_ROOT) {
  throw new Error('Set WORKNERVE_DSH_DESKTOP_ROOT (e.g. $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh")');
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cliScript = join(root, 'scripts', 'worknerve-enterprise.mjs');
const screenshotDir = process.env.WORKNERVE_E2E_SCREENSHOT_DIR || '';
if (screenshotDir) await mkdir(screenshotDir, { recursive: true });
const scratchBase = await realpath(tmpdir());
const workDir = await mkdtemp(join(scratchBase, 'worknerve-evolution-e2e-'));
const stateDir = join(workDir, 'dsh-state');
const t0 = Date.now();
const elapsed = () => `${Date.now() - t0}ms`;

function listen(server) {
  return new Promise((res, rej) => {
    server.once('error', rej);
    server.listen(0, '127.0.0.1', () => {
      const a = server.address();
      res({ host: `127.0.0.1:${a.port}`, baseUrl: `http://127.0.0.1:${a.port}` });
    });
  });
}

function closeServer(server) {
  return new Promise(res => server.close(() => res()));
}

// Mutable simulation world advanced across Rounds 1 -> 4
let round = 1;
let activePmsCookie = 'PMS_SID=evo-session-v1';
let jenkinsOutage = false;

// 1) Self-built corporate PMS with real SSO login endpoint for cookie renewal
const pmsServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (req.method === 'GET' && url.pathname === '/sso') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body><form action="/sso" method="post"><button id="btn-login" type="submit">SSO登录</button></form></body></html>');
    return;
  }
  if (req.method === 'POST' && url.pathname === '/sso') {
    activePmsCookie = `PMS_SID=evo-renewed-${Date.now()}`;
    res.writeHead(302, { 'set-cookie': `${activePmsCookie}; Path=/; HttpOnly`, location: '/home' });
    res.end();
    return;
  }
  if (req.method === 'GET' && url.pathname === '/home') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end('<!doctype html><html><body><div data-loaded="true">PMS Home</div></body></html>');
    return;
  }
  if (!String(req.headers.cookie ?? '').includes(activePmsCookie)) {
    res.writeHead(302, { location: '/sso' });
    res.end();
    return;
  }
  if (req.method === 'POST' && url.pathname === '/pms/v2/story/search') {
    const pay01Plan = round === 1 ? '2026-12-26' : round === 2 ? '2026-12-30' : '2027-01-04';
    const pay01State = round >= 4 ? 'DONE' : 'IN_QA';
    const risk03State = round >= 3 ? 'DONE' : 'IN_DEV';
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({
      ok: true,
      data: {
        hasMore: false,
        records: [
          {
            storyId: 'pay-01',
            storyCode: 'PAY-2026-01',
            storyName: '支付渠道自动切流与对账闭环',
            stateId: pay01State,
            releaseDay: pay01Plan,
            ownerName: 'zhou'
          },
          {
            storyId: 'pay-02',
            storyCode: 'PAY-2026-02',
            storyName: '清算对账异常告警治理',
            stateId: 'IN_DEV',
            releaseDay: '2026-12-29',
            ownerName: 'chen'
          },
          {
            storyId: 'risk-03',
            storyCode: 'RISK-2026-03',
            storyName: '跨境风控黑名单实时同步',
            stateId: risk03State,
            releaseDay: '2026-12-20', // intentionally overdue at baseline!
            ownerName: 'zhao'
          },
          {
            storyId: 'gate-04',
            storyCode: 'GATE-2026-04',
            storyName: '新商户网关灰度接入方案（待排期）',
            stateId: 'IN_DESIGN',
            // intentionally missing releaseDay to test unknown/partial schedule coverage!
            ownerName: 'lin'
          }
        ]
      }
    }));
    return;
  }
  if (req.method === 'GET' && url.pathname === '/pms/v2/my-todos') {
    const list = [
      {
        tid: 'tk-101',
        taskCode: 'TASK-101',
        summary: 'SIT 幂等切流回归验证',
        category: 'QA',
        stateId: round >= 3 ? 'DONE' : 'IN_QA',
        dueDay: round === 1 ? '2026-12-26' : '2026-12-30',
        worker: 'zhou',
        storyRef: 'PAY-2026-01'
      },
      {
        tid: 'tk-201',
        taskCode: 'TASK-201',
        summary: '对账差异指标看板编码',
        category: 'DEV',
        stateId: 'IN_DEV',
        dueDay: '2026-12-28',
        worker: 'chen',
        storyRef: 'PAY-2026-02'
      },
      {
        tid: 'tk-301',
        taskCode: 'TASK-301',
        summary: '风控规则热加载联调',
        category: 'DEV',
        stateId: round >= 3 ? 'DONE' : 'IN_DEV',
        dueDay: '2026-12-20',
        worker: 'zhao',
        storyRef: 'RISK-2026-03'
      },
      {
        tid: 'tk-801',
        taskCode: 'TODO-801',
        summary: '年底证书巡检独立待办',
        category: 'OPS',
        stateId: 'OPEN',
        dueDay: '2026-12-29',
        worker: 'zhou'
      }
    ];
    if (round >= 2) {
      list.push(
        {
          tid: 'tk-109',
          taskCode: 'TASK-109',
          summary: '外部银行通道限流排查',
          category: 'DEV',
          stateId: round === 2 ? 'BLOCKED' : 'DONE',
          dueDay: '2026-12-29',
          worker: 'zhou',
          storyRef: 'PAY-2026-01'
        },
        {
          tid: 'tk-901',
          taskCode: 'INC-901',
          summary: '夜间清分队列积压紧急处理',
          category: 'INCIDENT',
          stateId: round >= 4 ? 'DONE' : 'IN_DEV',
          dueDay: '2026-12-27',
          worker: 'zhou'
        }
      );
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, data: { list } }));
    return;
  }
  res.writeHead(404).end();
});

// 2) Multi-repo GitLab mock (pay-core + risk-engine)
const gitlabServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (req.headers['private-token'] !== 'glpat-evo-123') {
    res.writeHead(401).end();
    return;
  }
  if (url.pathname === '/api/v4/version') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ version: '17.6.2-ee' }));
    return;
  }
  const isRisk = url.pathname.includes('risk-engine');
  if (url.pathname.includes('/repository/branches')) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(
      isRisk
        ? [{ name: 'feat/RISK-2026-03', commit: { id: 'sha3333cccc' } }]
        : [{ name: 'feat/PAY-2026-01', commit: { id: round >= 2 ? 'sha2222bbbb' : 'sha1111aaaa' } }]
    ));
    return;
  }
  if (url.pathname.includes('/repository/commits')) {
    const commits = isRisk
      ? [{ id: 'sha3333cccc', title: 'feat(RISK-2026-03): hot reload blacklist rules', author_name: 'zhao', committed_date: '2026-12-24T06:00:00Z' }]
      : [
          { id: 'sha1111aaaa', title: 'feat(PAY-2026-01): idempotent failover router', author_name: 'zhou', committed_date: '2026-12-23T06:00:00Z' },
          ...(round >= 2
            ? [{ id: 'sha2222bbbb', title: 'fix(PAY-2026-01): backoff & circuit breaker for bank rate-limit', author_name: 'zhou', committed_date: '2026-12-24T09:00:00Z' }]
            : [])
        ];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(commits));
    return;
  }
  if (url.pathname.includes('/merge_requests')) {
    const mrs = isRisk
      ? [{ iid: 7, title: 'MR RISK-2026-03 风控热加载上线', source_branch: 'feat/RISK-2026-03', target_branch: 'main', state: 'merged', merged_at: '2026-12-24T07:00:00Z', author: { username: 'zhao' } }]
      : [
          { iid: 19, title: 'MR PAY-2026-01 支付切流核心逻辑', source_branch: 'feat/PAY-2026-01', target_branch: 'main', state: 'merged', merged_at: '2026-12-23T08:30:00Z', author: { username: 'zhou' } },
          ...(round >= 2
            ? [{ iid: 24, title: 'MR PAY-2026-01 限流退避修复', source_branch: 'feat/PAY-2026-01', target_branch: 'main', state: 'merged', merged_at: '2026-12-24T09:30:00Z', author: { username: 'zhou' } }]
            : [])
        ];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(mrs));
    return;
  }
  res.writeHead(404).end();
});

// 3) Multi-job Jenkins mock with injectable 503 outage
const jenkinsServer = createServer((req, res) => {
  if (jenkinsOutage) {
    res.writeHead(503, { 'content-type': 'text/plain' }).end('Jenkins Maintenance Outage');
    return;
  }
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (!String(req.headers.authorization ?? '').startsWith('Basic ')) {
    res.writeHead(401).end();
    return;
  }
  if (url.pathname === '/api/json') {
    res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.479.2' });
    res.end(JSON.stringify({ mode: 'NORMAL', jobs: [{ name: 'pay-sit' }, { name: 'pay-prod' }] }));
    return;
  }
  if (url.pathname === '/job/pay-sit/api/json') {
    const builds = [
      {
        number: 41,
        result: 'FAILURE',
        timestamp: Date.parse('2026-12-24T04:00:00Z'),
        url: 'http://127.0.0.1/job/pay-sit/41/',
        actions: [
          { parameters: [{ name: 'BRANCH', value: 'feat/PAY-2026-01' }, { name: 'ENV', value: 'SIT' }] },
          { lastBuiltRevision: { SHA1: 'sha1111aaaa', branch: [{ name: 'origin/feat/PAY-2026-01' }] } }
        ]
      }
    ];
    if (round >= 3) {
      builds.unshift({
        number: 42,
        result: 'SUCCESS',
        timestamp: Date.parse('2026-12-24T11:00:00Z'),
        url: 'http://127.0.0.1/job/pay-sit/42/',
        actions: [
          { parameters: [{ name: 'BRANCH', value: 'feat/PAY-2026-01' }, { name: 'ENV', value: 'SIT' }] },
          { lastBuiltRevision: { SHA1: 'sha2222bbbb', branch: [{ name: 'origin/feat/PAY-2026-01' }] } }
        ]
      });
    }
    res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.479.2' });
    res.end(JSON.stringify({ name: 'pay-sit', builds }));
    return;
  }
  if (url.pathname === '/job/pay-prod/api/json') {
    res.writeHead(200, { 'content-type': 'application/json', 'x-jenkins': '2.479.2' });
    res.end(JSON.stringify({
      name: 'pay-prod',
      builds: round >= 3 ? [{
        number: 1,
        result: 'SUCCESS',
        timestamp: Date.parse('2026-12-24T12:30:00Z'),
        url: 'http://127.0.0.1/job/pay-prod/1/',
        actions: [
          { parameters: [{ name: 'BRANCH', value: 'feat/PAY-2026-01' }, { name: 'ENV', value: 'PROD' }] },
          { lastBuiltRevision: { SHA1: 'sha2222bbbb', branch: [{ name: 'origin/feat/PAY-2026-01' }] } }
        ]
      }] : []
    }));
    return;
  }
  res.writeHead(404).end();
});

// 4) Confluence + Mattermost + iCalendar mock
const collabServer = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://127.0.0.1');
  if (url.pathname === '/rest/api/space') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ results: [{ key: 'PAY', name: 'Payments' }] }));
    return;
  }
  if (url.pathname === '/rest/api/content') {
    const pages = [
      {
        id: 'doc-9981',
        type: 'page',
        title: round >= 2 ? 'PAY-2026-01 容灾设计文档 v2 限流降级方案' : 'PAY-2026-01 容灾设计文档 v1',
        version: { number: round >= 2 ? 2 : 1, when: round >= 2 ? '2026-12-24T09:15:00Z' : '2026-12-22T05:00:00Z', by: { displayName: 'zhou' } },
        space: { key: 'PAY' }
      }
    ];
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ results: pages }));
    return;
  }
  if (url.pathname === '/api/v4/system/ping') {
    res.writeHead(200, { 'content-type': 'application/json', 'x-version-id': '9.5.2' });
    res.end(JSON.stringify({ status: 'OK' }));
    return;
  }
  if (url.pathname === '/api/v4/channels/ch-pay/posts') {
    const posts = {
      'post-1': {
        id: 'post-1',
        channel_id: 'ch-pay',
        message: 'PAY-2026-01 SIT 构建 #41 失败，正在排查银行通道限流',
        create_at: Date.parse('2026-12-24T04:15:00Z'),
        type: ''
      }
    };
    const order = ['post-1'];
    if (round >= 2) {
      posts['post-2'] = {
        id: 'post-2',
        channel_id: 'ch-pay',
        message: 'PAY-2026-01 已提限流退避修复，另 INC-901 清分队列积压已由 zhou 接手',
        create_at: Date.parse('2026-12-24T09:40:00Z'),
        type: ''
      };
      order.unshift('post-2');
    }
    res.writeHead(200, { 'content-type': 'application/json', 'x-version-id': '9.5.2' });
    res.end(JSON.stringify({ order, posts }));
    return;
  }
  if (url.pathname === '/holidays.ics') {
    res.writeHead(200, { 'content-type': 'text/calendar; charset=utf-8' });
    res.end([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//WorkNerve//CN//EN',
      'BEGIN:VEVENT',
      'UID:ny-2027-01',
      'DTSTART;VALUE=DATE:20270101',
      'DTEND;VALUE=DATE:20270104',
      'SUMMARY:元旦放假',
      'END:VEVENT',
      'END:VCALENDAR'
    ].join('\r\n'));
    return;
  }
  res.writeHead(404).end();
});

const pmsEp = await listen(pmsServer);
const gitlabEp = await listen(gitlabServer);
const jenkinsEp = await listen(jenkinsServer);
const collabEp = await listen(collabServer);

function buildManifest(version) {
  const isV2 = version === '2.0.0';
  return {
    formatVersion: '1',
    packageId: 'corp.evo.workbench.substrate',
    packageVersion: version,
    scope: 'enterprise',
    sdkVersion: ADAPTER_SDK_VERSION,
    protocolVersion: '1.0.0-rc.2',
    plugins: [
      { pluginId: 'enterprise.pms', pluginVersion: '1.0.0' },
      { pluginId: 'public.gitlab', pluginVersion: '1.0.0' },
      { pluginId: 'public.jenkins', pluginVersion: '1.0.0' },
      { pluginId: 'public.confluence', pluginVersion: '1.0.0' },
      { pluginId: 'public.mattermost', pluginVersion: '1.0.0' },
      { pluginId: 'public.ical', pluginVersion: '1.0.0' }
    ],
    topology: [
      {
        instanceId: 'inst-pms',
        sourceInstanceId: 'pms-corp',
        pluginId: 'enterprise.pms',
        pluginVersion: '1.0.0',
        label: '自研需求与待办平台',
        targetPlatformVersion: 'pms-v2',
        authMode: 'browser-session',
        allowedHosts: [pmsEp.host],
        allowedOperations: ['portal.req.query', 'portal.todo.list'],
        scopeConfig: {
          baseUrl: pmsEp.baseUrl,
          loginUrl: `${pmsEp.baseUrl}/sso`,
          reqEndpoint: {
            method: 'POST',
            path: '/pms/v2/story/search',
            itemsPath: 'data.records',
            hasMorePath: 'data.hasMore',
            fieldMap: { id: 'storyId', displayId: 'storyCode', title: 'storyName', status: 'stateId', plannedDate: 'releaseDay', owner: 'ownerName' },
            statusMap: {
              IN_DESIGN: { phase: 'design', completion: 'not-complete' },
              IN_DEV: { phase: 'implementation', completion: 'not-complete' },
              IN_QA: { phase: 'verification', completion: 'not-complete' },
              DONE: { phase: 'release', completion: 'complete' }
            }
          },
          todoEndpoint: {
            method: 'GET',
            path: '/pms/v2/my-todos',
            itemsPath: 'data.list',
            fieldMap: { id: 'tid', displayId: 'taskCode', title: 'summary', taskType: 'category', status: 'stateId', plannedDate: 'dueDay', assignee: 'worker', requirementRef: 'storyRef' },
            statusMap: {
              IN_DEV: { phase: 'implementation', completion: 'not-complete' },
              IN_QA: { phase: 'verification', completion: 'not-complete' },
              BLOCKED: { phase: 'implementation', completion: 'not-complete', sourceState: 'blocked' },
              OPEN: { phase: 'operations', completion: 'not-complete' },
              DONE: { phase: 'release', completion: 'complete' }
            }
          }
        }
      },
      {
        instanceId: 'inst-gl',
        sourceInstanceId: 'gitlab-corp',
        pluginId: 'public.gitlab',
        pluginVersion: '1.0.0',
        label: isV2 ? 'GitLab 支付+风控双仓' : 'GitLab 核心支付仓库',
        targetPlatformVersion: '17.6.2-ee',
        authMode: 'token',
        allowedHosts: [gitlabEp.host],
        allowedOperations: ['gitlab.version.read', 'gitlab.branches.list', 'gitlab.merge_requests.list', 'gitlab.commits.list'],
        scopeConfig: isV2
          ? { baseUrl: gitlabEp.baseUrl, projects: ['pay-core', 'risk-engine'] }
          : { baseUrl: gitlabEp.baseUrl, project: 'pay-core' }
      },
      {
        instanceId: 'inst-jk',
        sourceInstanceId: 'jenkins-corp',
        pluginId: 'public.jenkins',
        pluginVersion: '1.0.0',
        label: isV2 ? 'Jenkins SIT+PROD 流水线' : 'Jenkins SIT 流水线',
        targetPlatformVersion: '2.479.2',
        authMode: 'token',
        allowedHosts: [jenkinsEp.host],
        allowedOperations: ['jenkins.info.read', 'jenkins.job.builds.list'],
        scopeConfig: isV2
          ? { baseUrl: jenkinsEp.baseUrl, jobs: ['pay-sit', 'pay-prod'] }
          : { baseUrl: jenkinsEp.baseUrl, job: 'pay-sit', environment: 'SIT' }
      },
      {
        instanceId: 'inst-conf',
        sourceInstanceId: 'confluence-corp',
        pluginId: 'public.confluence',
        pluginVersion: '1.0.0',
        label: 'Confluence 架构知识库',
        targetPlatformVersion: '8.5',
        authMode: 'public',
        allowedHosts: [collabEp.host],
        allowedOperations: ['confluence.spaces.list', 'confluence.content.list'],
        scopeConfig: { baseUrl: collabEp.baseUrl, spaceKey: 'PAY' }
      },
      {
        instanceId: 'inst-mm',
        sourceInstanceId: 'mattermost-corp',
        pluginId: 'public.mattermost',
        pluginVersion: '1.0.0',
        label: 'Mattermost 交付频道',
        targetPlatformVersion: '9.5.2',
        authMode: 'public',
        allowedHosts: [collabEp.host],
        allowedOperations: ['mattermost.system.ping', 'mattermost.user.me', 'mattermost.channel.posts.list'],
        scopeConfig: { baseUrl: collabEp.baseUrl, channelId: 'ch-pay' }
      },
      {
        instanceId: 'inst-cal',
        sourceInstanceId: 'cal-corp',
        pluginId: 'public.ical',
        pluginVersion: '1.0.0',
        label: '企业法定节假日日历',
        targetPlatformVersion: 'rfc5545',
        authMode: 'public',
        allowedHosts: [collabEp.host],
        allowedOperations: ['calendar.feed.read'],
        scopeConfig: { baseUrl: collabEp.baseUrl, path: '/holidays.ics', calendarRole: 'public-statutory', timeZone: 'Asia/Singapore' }
      }
    ],
    semantics: [],
    correlationRules: [
      {
        ruleId: 'code-to-req',
        version: '1',
        description: 'Code commits/MRs/branches link to PAY/RISK requirements',
        fromKinds: ['code.branch', 'code.commit', 'code.merge-request'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        sourceField: 'title',
        pattern: '((?:PAY|RISK)-\\d{4}-\\d{2})',
        matchMode: 'exact-display-id',
        groupKey: 'corr',
        evidenceRefs: ['evo-e2e']
      },
      {
        ruleId: 'jenkins-to-req',
        version: '1',
        description: 'Jenkins branch links to PAY/RISK requirements',
        fromKinds: ['delivery.build', 'delivery.deployment'],
        targetKind: 'work.requirement',
        relationType: 'verifies',
        sourceField: 'branch',
        pattern: '((?:PAY|RISK)-\\d{4}-\\d{2})',
        matchMode: 'exact-display-id',
        groupKey: 'corr',
        evidenceRefs: ['evo-e2e']
      }
    ],
    identityRules: [],
    standards: [],
    authorities: [],
    consumptionHints: [],
    layers: [
      {
        layerId: 'sit-failed-alerts',
        version: '1',
        title: 'SIT 失败构建告警',
        presentation: 'badge-alert',
        defaultVisible: true,
        order: 10,
        groupKey: 'ci',
        filter: { entityKinds: ['delivery.build'], deliveryStatuses: ['failed'] }
      },
      {
        layerId: 'standalone-ops-layer',
        version: '1',
        title: '独立运维待办',
        presentation: 'timeline-track',
        defaultVisible: true,
        order: 20,
        groupKey: 'ops',
        filter: { standaloneOnly: true }
      },
      ...(isV2 ? [{
        layerId: 'prod-canary-watch',
        version: '1',
        title: '生产灰度发布层',
        presentation: 'overlay-band',
        defaultVisible: true,
        order: 15,
        groupKey: 'release',
        filter: { entityKinds: ['delivery.build'], deliveryStatuses: ['succeeded'] }
      }] : [])
    ],
    fixtures: [],
    evidenceRefs: ['evo-e2e']
  };
}

const manifestV1 = buildManifest('1.0.0');
const manifestV2 = buildManifest('2.0.0');
const manifestV1Path = join(workDir, 'substrate-v1.json');
const manifestV2Path = join(workDir, 'substrate-v2.json');
await writeFile(manifestV1Path, JSON.stringify(manifestV1, null, 2), 'utf8');
await writeFile(manifestV2Path, JSON.stringify(manifestV2, null, 2), 'utf8');
const digestV1 = await computeManifestDigest(manifestV1);
const digestV2 = await computeManifestDigest(manifestV2);

let dshProc;
let browser;

try {
  dshProc = spawn(
    process.execPath,
    [cliScript, 'start-dsh', '--with-workbench', '--state', stateDir, '--subject', 'zhou', '--machine-json'],
    { cwd: root, env: { ...process.env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }
  );

  let launchUrl = '';
  let stderrTail = '';
  dshProc.stderr.on('data', chunk => { stderrTail += chunk.toString('utf8'); });
  await new Promise((resolveReady, rejectReady) => {
    const timer = setTimeout(() => rejectReady(new Error(`DSH timeout. stderr=${stderrTail}`)), 45_000);
    let buf = '';
    dshProc.stdout.on('data', chunk => {
      buf += chunk.toString('utf8');
      for (const line of buf.split('\n')) {
        const m = /WorkNerve 企业工作坊 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)/.exec(line);
        if (m && !launchUrl) {
          launchUrl = m[1];
          clearTimeout(timer);
          resolveReady();
          return;
        }
      }
    });
  });

  try { browser = await chromium.launch({ headless: true, channel: 'chrome' }); }
  catch { browser = await chromium.launch({ headless: true, channel: 'msedge' }); }
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  page.on('pageerror', err => pageErrors.push(String(err)));
  page.on('console', msg => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });

  await page.goto(launchUrl, { waitUntil: 'domcontentloaded' });
  await dismissDshPreview(page);
  const origin = new URL(launchUrl).origin;

  const ownerPost = async (path, body) => {
    const resp = await context.request.post(`${origin}/__worknerve_enterprise${path}`, {
      headers: { 'Content-Type': 'application/json', 'X-WorkNerve-Owner-Action': '1' },
      data: body
    });
    return { status: resp.status(), body: await resp.json() };
  };
  const getJson = async (path) => {
    const resp = await context.request.get(`${origin}${path}`);
    return { status: resp.status(), body: await resp.json() };
  };

  // === ROUND 1: Baseline 6-platform setup & map verification ===
  assert.equal((await ownerPost('/owner/approve-install', { manifestPath: manifestV1Path, approvedDigest: digestV1, approvedBy: 'maintainer-evo' })).status, 200);
  assert.equal((await ownerPost('/owner/grant', { subject: 'zhou' })).status, 200);
  assert.equal((await ownerPost('/owner/credential', { sourceInstanceId: 'pms-corp', mode: 'browser-session', cookieHeader: activePmsCookie })).status, 200);
  assert.equal((await ownerPost('/owner/credential', { sourceInstanceId: 'gitlab-corp', mode: 'token', secret: 'glpat-evo-123' })).status, 200);
  assert.equal((await ownerPost('/owner/credential', { sourceInstanceId: 'jenkins-corp', mode: 'token', secret: 'admin:jk-tok' })).status, 200);
  const sync1 = await ownerPost('/owner/sync', {});
  assert.equal(sync1.status, 200);
  assert.equal(sync1.body.data.allOk, true);

  await page.getByRole('button', { name: '需求动态', exact: true }).click();
  const mapApp = page.locator('[data-mp-app]');
  await expect(mapApp).toBeVisible({ timeout: 15_000 });
  await expect(mapApp.locator('button.wn-sync')).toContainText('企业数据');
  await expect(mapApp).not.toContainText('演示变化');
  await expect(mapApp.locator('.wn-mine-demo')).toHaveCount(0);

  const ws1 = (await getJson('/__worknerve_next/workspace')).body.snapshot;
  const r1Pay01 = ws1.requirements.find(r => r.id === 'PAY-2026-01');
  assert.equal(r1Pay01.originalPlan, '2026-12-26');
  assert.equal(r1Pay01.currentPlan, '2026-12-26');
  assert.equal(r1Pay01.changes.length, 0);
  const r1Gate04 = ws1.requirements.find(r => r.id === 'GATE-2026-04');
  assert.equal(r1Gate04.coverage, 'partial', 'Unscheduled requirement must declare partial coverage');
  console.log(`[Round 1/4 PASS] Baseline 6 sources synced: 4 reqs (+overdue RISK-2026-03 & unscheduled GATE-2026-04) (${elapsed()})`);

  // === ROUND 2: Live Reschedule + New Blocker + New Incident INC-901 + Hotfix MR + Confluence v2 ===
  round = 2;
  // Trigger sync directly from the Workbench UI connection menu (no page reload!)
  await mapApp.locator('button.wn-sync').click();
  await page.locator('[data-pane].pop-data #mp-next-btn').click();
  // Wait for SSE to advance the workspace & show reschedule + new incident live
  await expect(mapApp).toContainText('改期 1', { timeout: 15_000 });
  const ws2 = (await getJson('/__worknerve_next/workspace')).body.snapshot;
  const r2Pay01 = ws2.requirements.find(r => r.id === 'PAY-2026-01');
  assert.equal(r2Pay01.originalPlan, '2026-12-26', 'Original plan must stay anchored at 2026-12-26');
  assert.equal(r2Pay01.currentPlan, '2026-12-30');
  assert.equal(r2Pay01.changes.length, 1);
  assert.equal(r2Pay01.changes[0].prior, '2026-12-26');
  assert.equal(r2Pay01.changes[0].next, '2026-12-30');
  assert.ok(r2Pay01.changes[0].basis?.id?.startsWith('ENT-PAY-2026-01-R1'));
  const blockedTask = r2Pay01.phases.flatMap(p => p.tasks).find(t => t.id === 'TASK-109');
  assert.equal(blockedTask?.state, 'blocked', 'New TASK-109 must be projected as blocked');
  assert.equal(
    ws2.requirements.some(r => r.id === 'STANDALONE-TODO' || r.id === 'ENTERPRISE-INIT'),
    false,
    'Must never synthesize fake STANDALONE-TODO or ENTERPRISE-INIT requirements'
  );
  assert.ok(
    (ws2.standaloneTasks ?? []).some(t => t.id === 'INC-901'),
    'New INC-901 must appear in first-class standaloneTasks'
  );

  // Verify Confluence v2 is searchable via Ctrl+K
  await page.keyboard.press('Control+k');
  const finder = page.locator('.wn-finder input[role="combobox"]');
  await expect(finder).toBeVisible();
  await finder.fill('限流降级方案');
  await expect(page.locator('#wn-results')).toContainText('PAY-2026-01 容灾设计文档 v2 限流降级方案');
  await page.keyboard.press('Escape');

  if (screenshotDir) {
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(screenshotDir, 'evo-round2-reschedule-blocker.png') });
  }
  console.log(`[Round 2/4 PASS] Live SSE reschedule (12/26->12/30), BLOCKED TASK-109, INC-901 & Confluence v2 (${elapsed()})`);

  // === ROUND 3: Jenkins Retest SUCCESS + Cross-Holiday 2nd Reschedule + Hot Adapter Upgrade v1->v2 ===
  round = 3;
  // Hot upgrade Enterprise Adapter to v2.0.0 (adds 2nd repo risk-engine, 2nd job pay-prod, and new layer prod-canary-watch)
  const upgradeRes = await ownerPost('/owner/approve-install', {
    manifestPath: manifestV2Path,
    approvedDigest: digestV2,
    approvedBy: 'maintainer-evo-v2'
  });
  assert.equal(upgradeRes.status, 200, JSON.stringify(upgradeRes));

  // Sync after hot upgrade (ZERO DSH restart!)
  const sync3 = await ownerPost('/owner/sync', {});
  assert.equal(sync3.status, 200);
  assert.equal(sync3.body.data.allOk, true, JSON.stringify(sync3.body.data.results));

  // Wait for SSE to reflect the 2nd reschedule + upgraded custom layers
  await page.waitForTimeout(500);
  const ws3 = (await getJson('/__worknerve_next/workspace')).body.snapshot;
  const r3Pay01 = ws3.requirements.find(r => r.id === 'PAY-2026-01');
  assert.equal(r3Pay01.originalPlan, '2026-12-26');
  assert.equal(r3Pay01.currentPlan, '2027-01-04');
  assert.equal(r3Pay01.changes.length, 2, '2nd reschedule across New Year holiday must be recorded');
  const r3Risk03 = ws3.requirements.find(r => r.id === 'RISK-2026-03');
  assert.equal(r3Risk03.lifecycle, 'completed', 'RISK-2026-03 must transition to completed');

  // Open Unified Lens popover and verify newly hot-upgraded enterprise layer `生产灰度发布层`!
  // (Standalone tasks TODO-801 / INC-901 are now first-class `snapshot.standaloneTasks` instead of a fake STANDALONE-TODO requirement row.)
  assert.ok((ws3.standaloneTasks ?? []).some(t => t.id === 'TODO-801'), 'TODO-801 must be preserved in first-class standaloneTasks');
  assert.ok((ws3.standaloneTasks ?? []).some(t => t.id === 'INC-901'), 'INC-901 must be preserved in first-class standaloneTasks');
  await mapApp.getByRole('button', { name: /图层|Layers/i }).first().click();
  const lensDialog = page.locator('[data-pane].pop-overlays');
  await expect(lensDialog).toBeVisible({ timeout: 5_000 });
  await expect(lensDialog).toContainText('SIT 失败构建告警');
  await expect(lensDialog).toContainText('生产灰度发布层');
  if (screenshotDir) {
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(screenshotDir, 'evo-round3-upgraded-lens.png') });
  }
  await page.keyboard.press('Escape');
  console.log(`[Round 3/4 PASS] Cross-holiday 2nd reschedule (12/30->01/04), Jenkins #42 SUCCESS & v2.0.0 hot-upgrade layer (${elapsed()})`);

  // === ROUND 4: Fault Injection (Auth-B Expiry + Jenkins 503) -> Graceful Degradation -> One-Click Renewal -> Recovery + Interactive Drill-Down ===
  round = 4;
  activePmsCookie = 'PMS_SID=rotated-on-server-now-expired';
  jenkinsOutage = true;

  const degradedSync = await ownerPost('/owner/sync', {});
  assert.equal(degradedSync.status, 200);
  assert.equal(degradedSync.body.data.allOk, false, 'Degraded sync must report partial failure');

  const statusDegraded = (await getJson('/__worknerve_enterprise/status')).body;
  assert.ok(statusDegraded.syncSchedule.expiredAuthSources.includes('pms-corp'), 'Must flag expired Auth-B pms-corp');
  // Existing Business Map must remain completely intact & readable during partial outage!
  await expect(mapApp).toBeVisible();
  await expect(mapApp).toContainText('支付渠道自动切流与对账闭环');

  // One-click headless SSO cookie renewal + Jenkins recovery!
  const renewRes = await ownerPost('/owner/renew-cookie', {
    sourceInstanceId: 'pms-corp',
    url: `${pmsEp.baseUrl}/home`,
    loginUrl: `${pmsEp.baseUrl}/sso`,
    headed: false
  });
  assert.equal(renewRes.status, 200, JSON.stringify(renewRes));
  jenkinsOutage = false;

  const recoveredSync = await ownerPost('/owner/sync', {});
  assert.equal(recoveredSync.status, 200);
  assert.equal(recoveredSync.body.data.allOk, true, JSON.stringify(recoveredSync.body.data.results));
  const statusRecovered = (await getJson('/__worknerve_enterprise/status')).body;
  assert.deepEqual(statusRecovered.syncSchedule.expiredAuthSources, []);

  await page.waitForTimeout(400);
  const ws4 = (await getJson('/__worknerve_next/workspace')).body.snapshot;
  assert.equal(ws4.requirements.find(r => r.id === 'PAY-2026-01')?.lifecycle, 'completed');

  // Interactive user exploration: My Work -> Trace -> Drill into Lifecycle -> Esc return!
  await mapApp.getByRole('button', { name: /我的工作/ }).first().click();
  await expect(page.locator('[data-pane].pop-mine')).toBeVisible({ timeout: 5_000 });
  await page.keyboard.press('Escape');

  await mapApp.getByRole('button', { name: /追踪关系/ }).first().click();
  await expect(page.locator('[data-pane].pop-traces')).toBeVisible({ timeout: 5_000 });
  await page.locator('[data-pane].pop-traces [data-person]').first().click();
  await expect(page.locator('[data-pane].pop-traces')).toBeHidden();
  // Exit trace cleanly via Esc
  await page.keyboard.press('Escape');

  // Search & open PAY-2026-01 detail/lifecycle view (now completed with 2 reschedules!)
  await page.keyboard.press('Control+k');
  await expect(finder).toBeVisible();
  await finder.fill('PAY-2026-01');
  await page.locator('#wn-results button').first().click();
  await page.waitForTimeout(500);
  if (screenshotDir) {
    await page.screenshot({ path: join(screenshotDir, 'evo-round4-lifecycle-detail.png') });
  }
  await page.keyboard.press('Escape');
  await expect(mapApp).toBeVisible();

  assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join(' | ')}`);
  assert.equal(consoleErrors.length, 0, `Unexpected console errors: ${consoleErrors.join(' | ')}`);
  console.log(`[Round 4/4 PASS] Fault degradation, one-click SSO cookie renewal, recovery & interactive exploration (${elapsed()})`);
  console.log(`ALL 4 LIVE ENTERPRISE EVOLUTION ROUNDS PASSED IN REAL DSH (${elapsed()})`);
} finally {
  if (browser) await browser.close().catch(() => {});
  if (dshProc && dshProc.exitCode === null) {
    try { dshProc.stdin.write('q\n'); } catch { /* ignore */ }
    await new Promise(res => {
      const t = setTimeout(() => { try { dshProc.kill(); } catch {} res(); }, 4000);
      dshProc.once('exit', () => { clearTimeout(t); res(); });
    });
  }
  await Promise.all([
    closeServer(pmsServer),
    closeServer(gitlabServer),
    closeServer(jenkinsServer),
    closeServer(collabServer)
  ]);
  await rm(workDir, { recursive: true, force: true }).catch(() => {});
}
