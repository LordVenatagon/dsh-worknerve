/**
 * Deterministic 100-item × 12-repo × 300-event × 6-month enterprise stress fixture
 * (ADR-0008 v2 · Layer 0 Anti-Goodhart Gate).
 *
 * Explicitly encodes hostile real-world conditions:
 * - All 4 work modes: requirement delivery, P0/P1 incidents & standalone todos,
 *   cross-year unbounded tech debt on Spaces, and release trains.
 * - 20 TBD unscheduled items with strictly `null` planned dates (zero fabricated dates).
 * - Multi-hop M:N links (1 MR -> 3 requirements; 1 monorepo build -> 8 requirements).
 * - 60+ character hostile CJK titles to guard against truncation/overlap regressions.
 * - 6-month calendar including Chinese statutory holidays, Sunday 调休补班, and an
 *   overlapping 封网 freeze window on a makeup workday.
 * - 1 deliberately expired/401 stale source alongside 3 healthy sources.
 */

const SPACES = Object.freeze([
  { id: 'space-root', parentId: null, name: 'Acme 研发中心' },
  { id: 'space-pay', parentId: 'space-root', name: '支付清算域' },
  { id: 'space-settle', parentId: 'space-root', name: '结算账务域' },
  { id: 'space-risk', parentId: 'space-root', name: '风控反欺诈域' },
  { id: 'space-infra', parentId: 'space-root', name: '基础平台域' }
]);

const REPOS = Object.freeze([
  'finance/pay/pay-gateway',
  'finance/pay/pay-core',
  'finance/pay/pay-reconcile',
  'finance/settle/settle-batch',
  'finance/settle/ledger-engine',
  'finance/settle/invoice-service',
  'risk/rule-engine',
  'risk/feature-store',
  'risk/decision-api',
  'infra/auth-sso',
  'infra/config-center',
  'infra/monorepo-deploy'
]);

const HOSTILE_CJK_PREFIXES = Object.freeze([
  '支付网关跨行清算对账引擎在高频并发退款与分账场景下的幂等性保障及异常补偿回滚改造专项',
  '结算批次多币种汇率实时换算与日终轧差核对链路在月末大促峰值流量下的限流降级全链路治理',
  '风控规则引擎实时特征计算管道跨机房双活容灾切换与异常交易熔断审计留痕一体化升级方案',
  '企业内网统一认证门户单点登录会话续期与多环境发布封网校验自动化协同工作流核心架构重构'
]);

const PEOPLE = Object.freeze([
  { id: 'person-zhou', name: '周明', email: 'zhou.ming@acme.corp', role: 'dev', kind: 'human' },
  { id: 'person-zhang-1', name: '张伟', email: 'zhang.wei.pay@acme.corp', role: 'dev', kind: 'human' },
  { id: 'person-zhang-2', name: '张伟', email: 'zhang.wei.risk@acme.corp', role: 'qa', kind: 'human' },
  { id: 'person-lin', name: '林悦', email: 'lin.yue@acme.corp', role: 'pm', kind: 'human' },
  { id: 'bot-jenkins', name: 'jenkins-bot', email: 'ci-bot@acme.corp', role: 'ci', kind: 'bot' }
]);

function addDays(baseIsoDate, offsetDays) {
  const [y, m, d] = baseIsoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return dt.toISOString().slice(0, 10);
}

export function buildScale100EnterpriseFixture() {
  const startDate = '2026-10-01';
  const totalCalendarDays = 183; // ~6 months
  const calendarDays = [];

  for (let i = 0; i < totalCalendarDays; i += 1) {
    const civilDate = addDays(startDate, i);
    const dt = new Date(civilDate + 'T00:00:00Z');
    const dow = dt.getUTCDay();
    let workStatus = dow === 0 || dow === 6 ? 'weekend' : 'workday';
    let releaseStatus = 'open';

    // Statutory holiday examples (National Day + New Year + Spring Festival sample)
    if (['2026-10-01', '2026-10-02', '2026-10-03', '2027-01-01'].includes(civilDate)) {
      workStatus = 'statutory-holiday';
    }
    // Chinese Sunday makeup workday (调休补班) overlapping with a freeze window!
    if (civilDate === '2026-10-10' || civilDate === '2026-12-27') {
      workStatus = 'makeup-workday';
    }
    if (['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'].includes(civilDate)) {
      releaseStatus = 'freeze';
    } else if (civilDate === '2027-01-04' || civilDate === '2027-01-18') {
      releaseStatus = 'release-window';
    }

    calendarDays.push(Object.freeze({ civilDate, workStatus, releaseStatus }));
  }

  const items = [];
  const spaceIds = ['space-pay', 'space-settle', 'space-risk', 'space-infra'];

  // 1) 65 regular requirements (including 15 TBD unscheduled and 10 multi-rescheduled)
  for (let i = 1; i <= 65; i += 1) {
    const isTbd = i > 50;
    const spaceId = spaceIds[(i - 1) % spaceIds.length];
    const baseOffset = (i * 2) % 140;
    const originalPlan = isTbd ? null : addDays(startDate, baseOffset + 14);
    const slipped = !isTbd && i % 5 === 0;
    const currentPlan = isTbd ? null : slipped ? addDays(originalPlan, 9) : originalPlan;
    const hostileTitle = i % 7 === 0
      ? `${HOSTILE_CJK_PREFIXES[i % HOSTILE_CJK_PREFIXES.length]} #${i}`
      : `核心业务能力迭代需求 ${String(i).padStart(3, '0')} · ${spaceId.replace('space-', '')}`;

    items.push(Object.freeze({
      id: `REQ-${500 + i}`,
      workMode: 'requirement',
      spaceId,
      title: hostileTitle,
      scheduleState: isTbd ? 'tbd' : 'scheduled',
      originalPlanDate: originalPlan,
      currentPlanDate: currentPlan,
      scheduleRevisions: slipped
        ? Object.freeze([
            { at: addDays(startDate, baseOffset + 5), to: addDays(originalPlan, 4), source: 'portal-audit' },
            { at: addDays(startDate, baseOffset + 10), to: currentPlan, source: 'portal-audit' }
          ])
        : Object.freeze([]),
      sourceId: i % 4 === 0 ? 'src-portal-stale' : 'src-portal-main',
      participants: Object.freeze([
        { personId: PEOPLE[i % 4].id, role: 'owner' },
        { personId: PEOPLE[(i + 1) % 4].id, role: 'reviewer' }
      ]),
      portalStatus: i % 6 === 0 ? 'developing' : 'testing',
      hasCrossSourceAdvance: i % 6 === 0
    }));
  }

  // 2) 12 P0/P1 incidents & standalone todos (5 TBD, 7 scheduled)
  for (let i = 1; i <= 12; i += 1) {
    const isTbd = i > 7;
    items.push(Object.freeze({
      id: i <= 6 ? `INC-${900 + i}` : `TODO-${800 + i}`,
      workMode: 'incident-or-todo',
      spaceId: spaceIds[i % spaceIds.length],
      title: i <= 6
        ? `P0 线上渠道回调超时抖动应急处置与根因复盘专项故障单 ${i}`
        : `独立运维待办：清理历史对账脚本与监控告警阈值校准 ${i}`,
      scheduleState: isTbd ? 'tbd' : 'scheduled',
      originalPlanDate: isTbd ? null : addDays('2026-12-20', i),
      currentPlanDate: isTbd ? null : addDays('2026-12-20', i),
      scheduleRevisions: Object.freeze([]),
      sourceId: 'src-portal-main',
      participants: Object.freeze([{ personId: PEOPLE[i % 4].id, role: 'assignee' }]),
      portalStatus: 'open',
      hasCrossSourceAdvance: false
    }));
  }

  // 3) 13 cross-year unbounded tech-debt items on Spaces
  for (let i = 1; i <= 13; i += 1) {
    items.push(Object.freeze({
      id: `DEBT-${100 + i}`,
      workMode: 'tech-debt',
      spaceId: spaceIds[i % spaceIds.length],
      title: `跨年度系统架构技术债重构专项 ${i}（无硬截止日，按空间持续演进）`,
      scheduleState: 'unbounded',
      originalPlanDate: null,
      currentPlanDate: null,
      scheduleRevisions: Object.freeze([]),
      sourceId: 'src-gitlab-main',
      participants: Object.freeze([{ personId: PEOPLE[i % 4].id, role: 'owner' }]),
      portalStatus: 'active',
      hasCrossSourceAdvance: false
    }));
  }

  // 4) 10 release trains
  for (let i = 1; i <= 10; i += 1) {
    const trainDate = addDays('2026-11-01', i * 14);
    items.push(Object.freeze({
      id: `REL-${String(i).padStart(2, '0')}`,
      workMode: 'release-train',
      spaceId: 'space-root',
      title: `合车发版列车 ${trainDate}（聚合多需求窗口）`,
      scheduleState: 'scheduled',
      originalPlanDate: trainDate,
      currentPlanDate: trainDate,
      scheduleRevisions: Object.freeze([]),
      sourceId: 'src-jenkins-prod',
      participants: Object.freeze([{ personId: 'person-lin', role: 'release-manager' }]),
      portalStatus: 'planned',
      hasCrossSourceAdvance: false
    }));
  }

  // 300 MR / Commit / Jenkins CI events (including explicit M:N fan-out)
  const events = [];
  for (let i = 1; i <= 300; i += 1) {
    const repo = REPOS[(i - 1) % REPOS.length];
    const kind = i % 3 === 0 ? 'ci-build' : i % 3 === 1 ? 'gitlab-mr' : 'git-commit';
    let linkedItemIds;
    if (i === 1) {
      // 1 MR -> 3 requirements (M:N test)
      linkedItemIds = ['REQ-501', 'REQ-502', 'REQ-503'];
    } else if (i === 3) {
      // 1 Monorepo Jenkins build -> 8 requirements (fan-out via Service/Release anchor)
      linkedItemIds = ['REQ-501', 'REQ-502', 'REQ-503', 'REQ-504', 'REQ-505', 'REQ-506', 'REQ-507', 'REQ-508'];
    } else {
      linkedItemIds = [items[(i - 1) % items.length].id];
    }

    events.push(Object.freeze({
      id: `EV-${String(i).padStart(4, '0')}`,
      kind,
      repo,
      commitSha: `sha-${String(i).padStart(6, '0')}`,
      occurredAt: `${addDays(startDate, (i * 3) % 175)}T06:30:00Z`,
      status: i % 17 === 0 ? 'failed' : kind === 'gitlab-mr' && i % 2 === 1 ? 'merged' : 'passed',
      actorId: kind === 'ci-build' ? 'bot-jenkins' : PEOPLE[i % 4].id,
      linkedItemIds: Object.freeze(linkedItemIds),
      ...(i === 3 ? { anchorNodeId: 'REL-01' } : {})
    }));
  }

  const sources = Object.freeze([
    { id: 'src-portal-main', kind: 'portal', health: 'fresh', watermarkAt: '2026-12-30T03:00:00Z', httpStatus: 200 },
    { id: 'src-gitlab-main', kind: 'gitlab', health: 'fresh', watermarkAt: '2026-12-30T03:05:00Z', httpStatus: 200 },
    { id: 'src-jenkins-prod', kind: 'jenkins', health: 'fresh', watermarkAt: '2026-12-30T03:04:00Z', httpStatus: 200 },
    {
      id: 'src-portal-stale',
      kind: 'portal',
      health: 'expired',
      watermarkAt: '2026-12-29T18:00:00Z',
      httpStatus: 401,
      reason: 'SSO session expired (deliberate stale source)'
    }
  ]);

  return Object.freeze({
    spaces: SPACES,
    repos: REPOS,
    people: PEOPLE,
    sources,
    calendarDays: Object.freeze(calendarDays),
    items: Object.freeze(items),
    events: Object.freeze(events)
  });
}
