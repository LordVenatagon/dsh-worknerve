// Rich, deterministic simulated enterprise dataset designed specifically for
// full Workbench + NextGen Timeline + Enterprise Adapter + DSH linkage testing.
// Zero real credentials, zero real enterprise URLs, 100% synthetic loopback data.
//
// Scenarios covered:
//   - REQ-501: Testing (status 30, NOT complete) with full 4-hop chain (Jenkins PROD/SIT -> GitLab MR/Branch -> TODO-801 -> REQ-501)
//   - REQ-502: In-progress (status 20), planned 2026-12-30 INSIDE year-end freeze window (12-29..12-31) + SIT build FAILURE
//   - REQ-503 & REQ-504: Identical title ("结算渠道参数优化") triggering candidate ambiguity warning (no blind auto-merge)
//   - REQ-505: Completed (status 90, done 2026-12-22) with merged MR & green PROD build
//   - REQ-506: Blocked & overdue (status 40, planned 2026-12-20) triggering delay risk signal
//   - TODO-802 & TODO-805: Standalone non-requirement todos (OPS_STANDALONE, SECURITY_AUDIT)
//   - TODO-803: Linked to unauthorized restricted requirement REQ-999 (fail-closed privacy boundary)

import { ADAPTER_SDK_VERSION } from '../../packages/contracts/src/adapter-sdk.ts';

export function createWorkbenchLinkageDataset() {
  const requirements = Object.freeze([
    {
      id: 'req-501',
      reqNo: 'REQ-501',
      title: '支付对账核心改造',
      statusCode: 30,
      statusText: '测试中',
      plannedDate: '2026-12-28',
      owner: 'zhou'
    },
    {
      id: 'req-502',
      reqNo: 'REQ-502',
      title: '跨境结算风控升级',
      statusCode: 20,
      statusText: '开发中',
      plannedDate: '2026-12-30', // Intentionally falls inside 2026-12-29..12-31 enterprise freeze!
      owner: 'zhou'
    },
    {
      id: 'req-503',
      reqNo: 'REQ-503',
      title: '结算渠道参数优化',
      statusCode: 20,
      statusText: '开发中',
      plannedDate: '2027-01-06',
      owner: 'lin'
    },
    {
      id: 'req-504',
      reqNo: 'REQ-504',
      title: '结算渠道参数优化', // Duplicate title with REQ-503 to verify candidate ambiguity handling
      statusCode: 10,
      statusText: '规划中',
      plannedDate: '2027-01-12',
      owner: 'chen'
    },
    {
      id: 'req-505',
      reqNo: 'REQ-505',
      title: '对账单异步导出优化',
      statusCode: 90,
      statusText: '已上线完成',
      plannedDate: '2026-12-22',
      actualDate: '2026-12-22',
      owner: 'zhou'
    },
    {
      id: 'req-506',
      reqNo: 'REQ-506',
      title: '老旧清分批处理迁移',
      statusCode: 40,
      statusText: '阻塞延期',
      plannedDate: '2026-12-20', // Intentionally overdue
      owner: 'lin'
    }
  ]);

  const todos = Object.freeze([
    {
      id: 'todo-801',
      todoNo: 'TODO-801',
      todoType: 'DEV_TASK',
      title: '修复支付对账精度与并发锁',
      statusCode: 20,
      statusText: '进行中',
      reqNo: 'REQ-501',
      plannedDate: '2026-12-28',
      assignee: 'zhou'
    },
    {
      id: 'todo-802',
      todoNo: 'TODO-802',
      todoType: 'OPS_STANDALONE',
      title: '年底机房巡检与备份演练',
      statusCode: 20,
      statusText: '进行中',
      reqNo: null,
      plannedDate: '2026-12-29',
      assignee: 'zhou'
    },
    {
      id: 'todo-803',
      todoNo: 'TODO-803',
      todoType: 'SUPPORT_TASK',
      title: '协助排查合规审计脚本',
      statusCode: 20,
      statusText: '进行中',
      reqNo: 'REQ-999', // Restricted requirement not returned to zhou
      plannedDate: '2026-12-30',
      assignee: 'zhou'
    },
    {
      id: 'todo-804',
      todoNo: 'TODO-804',
      todoType: 'QA_TASK',
      title: '跨境风控规则高并发压测',
      statusCode: 20,
      statusText: '进行中',
      reqNo: 'REQ-502',
      plannedDate: '2026-12-29',
      assignee: 'zhou'
    },
    {
      id: 'todo-805',
      todoNo: 'TODO-805',
      todoType: 'SECURITY_AUDIT',
      title: 'Q4 密钥轮换与访问日志复核',
      statusCode: 10,
      statusText: '待开始',
      reqNo: null,
      plannedDate: '2026-12-31',
      assignee: 'zhou'
    },
    {
      id: 'todo-806',
      todoNo: 'TODO-806',
      todoType: 'DBA_CHANGE',
      title: '清分历史归档表索引变更审批',
      statusCode: 40,
      statusText: '阻塞中',
      reqNo: 'REQ-506',
      plannedDate: '2026-12-26',
      assignee: 'lin'
    }
  ]);

  const gitlabSeedPlan = Object.freeze({
    projectName: 'pay-workbench-demo',
    branches: Object.freeze([
      {
        name: 'feat/REQ-501-reconcile',
        commitMessage: 'fix(TODO-801): reconcile REQ-501 ledger locking & precision',
        filePath: 'src/reconcile-lock.txt',
        fileContent: 'REQ-501 ledger reconciliation concurrency guard v1\n',
        mrTitle: 'feat(TODO-801): REQ-501 支付对账核心改造'
      },
      {
        name: 'feat/REQ-502-risk-engine',
        commitMessage: 'feat(TODO-804): add cross-border velocity rule for REQ-502',
        filePath: 'src/risk-rule.txt',
        fileContent: 'REQ-502 cross-border risk velocity threshold v1\n',
        mrTitle: 'feat(TODO-804): REQ-502 跨境结算风控升级'
      },
      {
        name: 'feat/channel-param-tuning',
        commitMessage: 'chore: update routing weights [TITLE:结算渠道参数优化]',
        filePath: 'src/channel-weights.txt',
        fileContent: 'Ambiguous title commit for REQ-503 / REQ-504 disambiguation test\n',
        mrTitle: 'chore: 结算渠道参数优化（待确认归属 REQ-503 或 REQ-504）'
      },
      {
        name: 'feat/REQ-505-async-export',
        commitMessage: 'feat: async statement export stream for REQ-505',
        filePath: 'src/async-export.txt',
        fileContent: 'REQ-505 async export completed\n',
        mrTitle: 'feat: REQ-505 对账单异步导出优化'
      }
    ])
  });

  const mattermostPosts = Object.freeze([
    '跟进 REQ-501：分支 feat/REQ-501-reconcile 已通过 SIT 和 PROD 构建，但业务测试（状态码 30）尚未结束，不可标记完成。',
    '风险提醒 REQ-502：计划上线日 2026-12-30 落在年底封网窗口（12-29~12-31），且 SIT 压测构建失败，需尽快调整排期。',
    '请确认 [TITLE:结算渠道参数优化] 本次提交究竟归属 REQ-503 还是 REQ-504（存在同名需求歧义）。',
    '阻塞同步 REQ-506：计划上线 2026-12-20 已超期，TODO-806 仍在等待 DBA 审批。',
    '独立值班提醒 TODO-802：2026-12-29 年底机房巡检与备份演练按时推进。'
  ]);

  const confluencePages = Object.freeze([
    {
      id: '1001',
      spaceKey: 'PAY',
      title: 'REQ-501 支付对账核心改造架构设计',
      status: 'current',
      version: 4,
      when: '2026-12-21T09:30:00.000Z',
      author: 'zhou'
    },
    {
      id: '1002',
      spaceKey: 'PAY',
      title: 'REQ-502 跨境结算风控规则与封网应急预案',
      status: 'current',
      version: 2,
      when: '2026-12-23T14:15:00.000Z',
      author: 'zhou'
    },
    {
      id: '1003',
      spaceKey: 'ARCH',
      title: '2026 年末封网发布红线与值班规范',
      status: 'current',
      version: 1,
      when: '2026-12-18T11:00:00.000Z',
      author: 'lin'
    }
  ]);

  const publicCalendarIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//WorkNerve Linkage//Public CN Holidays//ZH',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20270101',
    'DTEND;VALUE=DATE:20270102',
    'SUMMARY:元旦法定节假日',
    'CATEGORIES:HOLIDAY',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const enterpriseCalendarIcs = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//WorkNerve Linkage//Enterprise Freeze Calendar//ZH',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20261229',
    'DTEND;VALUE=DATE:20270101',
    'SUMMARY:年末三天封网禁发窗口',
    'CATEGORIES:FREEZE',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'DTSTART;VALUE=DATE:20270104',
    'DTEND;VALUE=DATE:20270105',
    'SUMMARY:元旦企业调休上班',
    'CATEGORIES:WORKDAY',
    'END:VEVENT',
    'END:VCALENDAR'
  ].join('\r\n');

  const standardRulesAndSemantics = Object.freeze({
    semantics: [
      {
        formatVersion: '0.1',
        semanticId: 'linkage.req.status-30',
        version: '1',
        kind: 'state-term',
        applicability: { sourceInstanceId: 'linkage-portal' },
        definition: '状态码 30=测试中（未完成），即使 PROD 构建成功也不等于需求交付完成',
        canonicalTarget: 'work.requirement.state',
        groupKey: 'req-status',
        evidenceRefs: ['linkage-seed']
      },
      {
        formatVersion: '0.1',
        semanticId: 'linkage.req.status-40',
        version: '1',
        kind: 'state-term',
        applicability: { sourceInstanceId: 'linkage-portal' },
        definition: '状态码 40=阻塞延期，需在工作台突出展示风险',
        canonicalTarget: 'work.requirement.state',
        groupKey: 'req-status',
        evidenceRefs: ['linkage-seed']
      }
    ],
    correlationRules: [
      {
        ruleId: 'todo-req-ref',
        version: '1',
        description: 'Todo requirementRef links to Requirement displayId',
        fromKinds: ['work.task'],
        targetKind: 'work.requirement',
        relationType: 'belongs_to',
        matchMode: 'exact-display-id',
        sourceField: 'requirementRef',
        groupKey: 'corr',
        evidenceRefs: ['linkage-seed']
      },
      {
        ruleId: 'branch-to-req',
        version: '1',
        description: 'GitLab branch feat/REQ-xxx links to Requirement',
        fromKinds: ['code.branch'],
        targetKind: 'work.requirement',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'branch',
        pattern: '(REQ-\\d+)',
        groupKey: 'corr',
        evidenceRefs: ['linkage-seed']
      },
      {
        ruleId: 'mr-to-todo',
        version: '1',
        description: 'GitLab MR title TODO-xxx links to Task',
        fromKinds: ['code.merge-request'],
        targetKind: 'work.task',
        relationType: 'implements',
        matchMode: 'exact-display-id',
        sourceField: 'title',
        pattern: '(TODO-\\d+)',
        groupKey: 'corr',
        evidenceRefs: ['linkage-seed']
      },
      {
        ruleId: 'commit-title-ambiguity',
        version: '1',
        description: 'Commit [TITLE:...] links by title (produces candidate ambiguity on duplicate titles)',
        fromKinds: ['code.commit'],
        targetKind: 'work.requirement',
        relationType: 'related_to',
        matchMode: 'title-match',
        sourceField: 'message',
        pattern: '\\[TITLE:([^\\]]+)\\]',
        groupKey: 'corr',
        evidenceRefs: ['linkage-seed']
      },
      {
        ruleId: 'jk-sha-to-branch',
        version: '1',
        description: 'Jenkins build commitSha links to GitLab branch/MR',
        fromKinds: ['delivery.build'],
        targetKind: 'code.branch',
        relationType: 'produces',
        matchMode: 'commit-sha',
        sourceField: 'commitSha',
        groupKey: 'corr',
        evidenceRefs: ['linkage-seed']
      },
      {
        ruleId: 'jk-branch-to-branch',
        version: '1',
        description: 'Jenkins build branch links to GitLab branch',
        fromKinds: ['delivery.build'],
        targetKind: 'code.branch',
        relationType: 'produces',
        matchMode: 'branch-name',
        sourceField: 'branch',
        groupKey: 'corr',
        evidenceRefs: ['linkage-seed']
      },
      {
        ruleId: 'mm-post-to-req',
        version: '1',
        description: 'Mattermost post mentioning REQ-xxx links to Requirement',
        fromKinds: ['work.task'],
        targetKind: 'work.requirement',
        relationType: 'related_to',
        matchMode: 'exact-display-id',
        sourceField: 'title',
        pattern: '(REQ-\\d+)',
        groupKey: 'corr',
        evidenceRefs: ['linkage-seed']
      },
      {
        ruleId: 'mm-post-to-branch',
        version: '1',
        description: 'Mattermost post mentioning feat/... links to GitLab branch',
        fromKinds: ['work.task'],
        targetKind: 'code.branch',
        relationType: 'related_to',
        matchMode: 'branch-name',
        sourceField: 'title',
        pattern: '(feat/[A-Za-z0-9._-]+)',
        groupKey: 'corr',
        evidenceRefs: ['linkage-seed']
      }
    ],
    standards: [
      {
        standardId: 'linkage.git.commit',
        version: '1.0.0',
        category: 'git-commit',
        title: '企业 Git 提交规范',
        summary: '提交信息需包含 TODO 或 REQ 编号',
        rules: ['format: <type>(TODO-<id>): <desc>', 'feature branch: feat/REQ-<id>-<slug>']
      },
      {
        standardId: 'linkage.release.freeze',
        version: '1.0.0',
        category: 'release-window',
        title: '年末封网发布红线',
        summary: '2026-12-29 至 2026-12-31 禁止常规需求发布上线',
        rules: ['freezeBlocksRelease: true', '例外发布须走紧急变更审批']
      }
    ],
    calendarPolicy: {
      policyId: 'linkage.calendar.policy',
      version: '1',
      businessTimeZone: 'Asia/Shanghai',
      precedence: ['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend'],
      freezeBlocksRelease: true
    },
    authorities: [
      {
        declarationId: 'auth-linkage-req-completion',
        sourceInstanceId: 'linkage-portal',
        entityKind: 'work.requirement',
        authoritativeFields: ['state.completion'],
        groupKey: 'req-status'
      }
    ],
    layers: [
      {
        layerId: 'layer.release-freeze-risk',
        version: '1',
        title: '发布封网与风险告警层',
        description: '叠加年末封网窗口、失败构建与阻塞延期需求',
        presentation: 'overlay-band',
        defaultVisible: true,
        order: 10,
        groupKey: 'custom-layers',
        filter: {
          calendarRoles: ['enterprise-freeze', 'public-statutory'],
          deliveryStatuses: ['failed'],
          entityKinds: ['delivery.build', 'work.requirement']
        }
      },
      {
        layerId: 'layer.requirement-delivery',
        version: '1',
        title: '需求与交付主轨',
        description: '自研需求平台的需求进度与多跳交付关系',
        presentation: 'timeline-track',
        defaultVisible: true,
        order: 20,
        groupKey: 'custom-layers',
        filter: {
          entityKinds: ['work.requirement'],
          sourceInstanceIds: ['linkage-portal'],
          includeRelations: true
        }
      },
      {
        layerId: 'layer.standalone-todos',
        version: '1',
        title: '独立运维与安全待办',
        description: '无关联需求的独立待办事项（不强造父需求）',
        presentation: 'side-feed',
        defaultVisible: true,
        order: 30,
        groupKey: 'custom-layers',
        filter: {
          entityKinds: ['work.task'],
          sourceInstanceIds: ['linkage-portal'],
          standaloneOnly: true
        }
      },
      {
        layerId: 'layer.candidate-ambiguities',
        version: '1',
        title: '同名候选歧义提醒',
        description: '需要人工确认归属的候选关联（如 REQ-503 vs REQ-504）',
        presentation: 'badge-alert',
        defaultVisible: true,
        order: 40,
        groupKey: 'custom-layers',
        filter: {
          includeAmbiguitiesOnly: true
        }
      },
      {
        layerId: 'layer.architecture-docs',
        version: '1',
        title: '架构设计与规范文档',
        description: 'Confluence 设计文档（默认折叠，按需开启）',
        presentation: 'side-feed',
        defaultVisible: false,
        order: 50,
        groupKey: 'custom-layers',
        filter: {
          entityKinds: ['work.requirement'],
          resourceTypes: ['confluence.page']
        }
      }
    ]
  });

  return Object.freeze({
    sdkVersion: ADAPTER_SDK_VERSION,
    requirements,
    todos,
    gitlabSeedPlan,
    mattermostPosts,
    confluencePages,
    publicCalendarIcs,
    enterpriseCalendarIcs,
    standardRulesAndSemantics
  });
}
