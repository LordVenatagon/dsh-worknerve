# WorkNerve #67 · M3 部署持续异常的个人风险判定与恢复 · 实施与自测报告（候选可审）

## 任务、授权、基准与候选状态

- 任务：`WN-M3-RISK-EPISODE` / [#67](https://github.com/LordVenatagon/dsh-worknerve/issues/67)；父目标 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。协调者 root `lead` 已登记 intake 为 issue #67 comment 7726249290；attempt `m3-risk-episode-01`。
- 执行身份：单一实施写入者 `risk-episode-implementer`。本轮不 spawn 子 Agent、不调用 GitHub 写接口、不 push/建 PR/合并、不改 main 或其他工作树/分支，不使用真实企业数据、真实凭据或外发提醒。
- 工作区：隔离 git worktree `D:\itemPerson\dsh-worknerve-wt\m3-risk-episode`；分支 `codex/m3-risk-episode`。
- 实际 base：`9724f84807032ba7049c024e80bc6a2ba9f76450`（main，Merge PR #92；#66 已合入）。
- 本地分步提交（均基于 base，无 rebase/reset/强推）：
  - `72b4cfe` `feat(m3): evaluate and persist REQ-050 deployment risk episodes (#67)`： Perception 纯求值/投影、共享契约、SQLite 持久化、受管入口与 ViewClient 消费能力。
  - `cb18a45` `test(m3): verify fixed-clock risk episodes, recovery, revocation, disconnect and restart (#67)`：合成 fixture 与 8 个集成/反例测试。
  - 本报告为后续文档提交；功能/测试 head 为 `cb18a45`（完整 SHA 见最终回报），候选最终 HEAD 为该报告文档提交，完整 SHA 在最终回报给出。
- 状态：**候选可审 / review-ready**。以下均为实施者自测证据，不签发独立 PASS、阶段验收或产品验收；待独立复核确认。

## 原目标与交付摘要

在 #66 已合入的受管合成 REQ-050 需求/部署双源、批准组、撤权/重授、回执与 Context/Perception 基础上，新增**部署持续异常的个人风险判定与恢复**：把单次失败事件（canonical `source_event`，仅由来源提交）与持续异常风险（Perception 派生的 Condition/episode/attention）分开，按 REQ-050 明确确认的合成个人策略向工作台实际消费方提供可解释风险、证据、到期与恢复状态。

| issue #67 验收点 | 实际交付与可复跑证据 |
| --- | --- |
| 10:00 失败后，已获准发起人按即时策略进入候选，测试按样例等待 30 分钟 | 受管入口 `runtime.openView(subject).query({capability:'perception.risk.read', requirementId:'REQ-050'})` 读取真实持久化投影；`store.risk()` 提供固定时钟评估/到期/候选/本地回执。A（已确认 immediate 合成策略）10:00 得到 `pending` 候选；T（已确认 sustained 30min 合成策略）10:00 `deferred`，到期记录 `dueAt=2026-12-15T02:30:00.000Z`（SGT 10:30）。见「固定时钟贯穿样例」。 |
| 10:10 新尝试失败另记事件，持续异常起点保持 | 合成部署目标 `DEP-7`：10:05 观察到重试 `running v8`（独立事件 `run:DEP-7:status:running:v8`，非已证恢复），10:10 `failed v9`（独立事件 `run:DEP-7:status:failed:v9`，与 10:00 `failed v7` 不同 occurrence）。同一目标仍未解除，episode 起点/连续性锚点保持 `02:00:00.000Z`，T 的同一 scheduled due token 不被重置；证据列表保留两次 failed occurrence。 |
| 连续性成立时 10:30 到期不写新业务事件 | 10:30 评估使 T 的 due `scheduled→fired`，生成唯一 `pending` 候选 `intentKey=…:ep1:req050-profile-t-tester:sustained:…`；`source_event`、`source_notification`、`deployment_run_fact`、`source_partition` 与评估前逐行相等；A 只保留 10:00 已接受的即时提示。 |
| 其他目标的恢复不解除本目标风险 | `DEP-7`/`DEP-8` 同时失败时，A 产生两个按 target/episode 独立的风险与候选；10:10 仅 `DEP-8` 恢复（`succeeded v2`），`DEP-8` episode `cleared`、未交付 intent `cancelled/cleared`，`DEP-7` 仍 `active/true/eligible` 且其 accepted intent 不变；T（策略仅覆盖 `DEP-7`）10:30 仍只为 `DEP-7` 生成候选。 |
| 10:20 已恢复则取消到期项并保留历史 | 10:20 `DEP-7 succeeded v8` 经 #66 提交；评估后 A 未交付 pending intent `cancelled/cleared`，T due `cancelled/cleared` 且 `firedAt=null`；episode `cleared`、`endedAt=02:20:00.000Z`，失败证据与 canonical 事件仍保留，历史 due/intent 仍可查。10:30 旧 token 返回 `{status:'stale-due',reason:'cleared'}`，不写事件、不提示。 |
| 断连转未知，不清风险或升级阻塞 | 受信 `setConnectivity({connectivity:'disconnected',at:…})` 后评估：`signal.truth='unknown'`、`reasonCode='source-disconnected'`、`lastKnown={truth:'true',evaluatedAt:02:00:00.000Z}`；episode `uncertain`、`endedAt=null`、`endReason=null`，不清除、不标 `blocked`；`priority` 仍 `attention`、非 `urgent`，不产生阻塞/业务事件。重连后同一 episode 起点仍 10:00，但 `verifiedSince` 重置为重连评估时刻 10:40，不累计断连间隔；T 新 due=11:10（旧 10:30 token 永久失效）。 |
| 10:15 撤权后旧计时无效 | `store.revoke({subject:'T',source:'deployments',at:T10:15})` 同一 SQLite owner 事务中撤销 grant、递增 generation/epoch、将 T 的 open episode 置 `revoked`、`noticeBarred=1`，取消 T scheduled due 与 pending/claimed intent；之后 T 的风险查询/评估/到期/候选/历史全部 `unavailable`，旧 token 在 10:30 返回 `unavailable`。重授（gen4）后旧 token 返回 `stale-due/revoked`；新基线读取（events=0/notifications=0）后同一 episode 以 `noticeBarred=true` 恢复静态风险，`eligibility='suppressed'`、无新 due/intent/候选，不重播旧提示。 |
| 重启时不得重复提示 | 10:30 T pending 候选在 close/reopen 前查询与重开后查询 deepEqual；重开后 `candidates` 仍恰为同一 `intentKey`，再次评估 `newCandidates=[]`、历史 intents 仍 1 条、due 仍 fired 1 条。本地 `accept` 后再次重启：A/T 投影 intent 均 `accepted`、候选为空，后续评估不再产生新 intent。 |
| 固定时钟逐步预期、实际风险投影、到期记录和重启前后对照 | 本报告下列各表；`tests/integration/risk-episode.test.mjs` 断言完整风险对象/证据/到期/历史结构及重启前后 deepEqual；时间由每次调用显式 `evaluatedAt` 固定时钟传入，领域/存储/入口均不读 wall clock、无默认 30min 常量回退。 |
| 关键断言变异验证并恢复 | 8 个生产代码变异（领域求值/投影 + SQLite owner）逐一 rebuild 后测试均预期 FAIL，逐次恢复原文并 rebuild；恢复后 8/8 PASS。见「变异验证」。 |
| 仅合成数据/临时 SQLite/不降断言/不伪造通过 | fixture 仅公开合成 `REQ-050`、`DEP-7/8/9`、账户/策略/时间；临时目录 SQLite；断言为独立预期而非实现输出快照；未修改既有 #66/#65/#60/#49 断言。 |

## 设计对应

权威依据：`docs/architecture/software/BUSINESS-DOMAINS.md` DD-06 §§3–6（PER-003–006、H3）、DD-05 §3–§6；`docs/PERCEPTION-ARCHITECTURE.md` PER-003、PER-004 §4.1/§5、PER-005 §1–§4/§5、PER-006 §2–§4；`docs/adapter/ED-05-RUNTIME-AND-SYNCHRONIZATION.md` §5–§6；`docs/architecture/software/KERNELS.md` 现行约束/§12/§14 与「C. 贯穿现有 REQ-050 例」「4. 时间驱动、持久化和反例」；`STRUCTURE.md`、`ENGINEERING.md`、`software/README.md#j06`；以及 #66 已合入实现与报告 `docs/reports/WN-M3-SOURCE-ISOLATION.md`。

| 设计约束 | 本次实现 |
| --- | --- |
| PER-004 三轴独立、四值真值、不造总分/阻塞 | 风险 `signal` 独立输出 `truth:true/false/unknown`、`provenance:'derived'`、coverage/limitations、ruleVersion、evaluatedAt、reasonCode、basisRefs、合法证据与 `lastKnown`。无风险总分；不写正式 State/Event/需求 blocked；`DEP-7` 风险不会把需求判为正式阻塞。10:20 恢复后才 `truth:false/cleared`；断连仅 `unknown+lastKnown`。 |
| PER-004 §4.1 时序影响：immediate / sustained / 门槛 | 已确认合成策略 A（发起人，`DEP-7/DEP-8`，immediate，priority attention）与 T（测试，仅 `DEP-7`，sustained，显式 `sustainedWindowMs=1800000`，priority attention）。未实现门槛组合 DSL/自动阻塞；本切片仅 REQ-050 样例的部署持续异常策略，不把 30min 硬编码为默认。 |
| PER-003/PER-005：Event 与 Condition/episode 分开 | 失败/重试/成功 `source_event` 只由 #66 来源提交；风险评估仅派生并持久化个人 `risk_episode/risk_due/risk_intent`。同一目标同一成立周期只开一个 `episodeKey`；重试/新失败 occurrence/重复评估/重启/策略重评不制造新 episode；只有已证解除（succeeded）后再次失败才开 `ep2` 并允许新提示。 |
| PER-005：true→unknown→true 不假解除/不累计未知间隔/不重发初次提示 | 断连使 `status='uncertain'`、`continuitySince=null`、`lastVerifiedAt` 保留最后可信值；重连仍失败时同一 episode 保留原 `startedAt=10:00`，`verifiedSince=重连评估时刻`、`interrupted=true`，新 due 从重连锚点+策略窗口计算。A 的 immediate intent 已 accepted，不重复；T 的旧 due 已取消，旧 token 不生效，只有新 token 在 11:10 首次成熟。 |
| PER-005：恢复取消过时提示、保留历史；撤权优先 | 验证恢复：scheduled due→cancelled/cleared，pending/claimed intent→cancelled/cleared，accepted 保持为历史不假装召回；episode `cleared` 保留失败证据。撤权：同一事务取消 due/pending/claimed、open episode→`revoked`（非 cleared）、`noticeBarred=1`，查询/评估 fail closed `unavailable`；重授不复活旧 due/intent，不把旧历史变实时。 |
| PER-005：稳定身份、单意图 CAS/去重、不承诺外发 exactly-once | `episodeKey` 基于 subject/rule/target/seq；`intentKey` 基于 subject/episode/policy/stage/channel；`risk_intent` 唯一约束 + `claims` pending→claimed CAS + `accept` 幂等持久化。`risk_due` token 为应用层生成的随机 UUID，旧/过期 token 返回 `stale-due` 不写状态。仅本地工作台候选与本机 claim/accept 回执，不做真实外发、不宣称外部 exactly-once。 |
| H3/ED-05：#49 时钟/持久进度基础与 #66 实际入口 | 复用 #66 `openReq050Store` 单一私有 SQLite 连接（WAL/FULL/FK/busy_timeout/WAL 校验、短 `BEGIN IMMEDIATE`、授权先于解释、回执/撤权/generation 纪律），在同一文件增量创建 Perception 自有 `risk_*` 表；不改 `r101-store.ts`/#49 表/事务或 #66 现有表列。固定评估时钟由受信调用方每次传入 `evaluatedAt`；领域不读存储/模型/系统时钟，写路径原子提交 episodes/due/intents/subject state；外部锁回滚有回归。 |
| 架构依赖方向（GOV/architecture-check） | 纯域位于 `domains/perception/risk-episode.ts`，通过 `@worknerve/contracts/risk` 类型与 `RiskDomainPort` 由 composition 注入 `infrastructure/req050-risk.ts`；infrastructure 不 import domains；`composition` 是唯一装配/外部输入点，ViewClient 仅加新能力分支。`pnpm architecture-check` 36/36 PASS。 |
| 不新增依赖/配置，不建编辑器/不收默认阈值 | 未改锁文件、根配置、CI、依赖版本；仅 `packages/contracts/package.json` 增加私有 `./risk` 导出（与 #66 `./sources` 同型）。策略为代码内不可变合成确认 fixture，无写策略 API/编辑器；无效/缺确认策略被 `usableRiskPolicies` fail-closed 丢弃，绝无窗口回退。 |

### 公开入口与真实纵向路径

测试仅 import 构建产物 `@worknerve/dsh-plugin/backend`：

1. `createManagedBackendRuntime({ req050DatabasePath: <临时 SQLite> })` → `start()`；`runtime.req050()` 返回 #66 源控制 + 新增 `risk()`。
2. `runtime.req050().risk()`（受信宿主/调度器入口，owner generation 失效返回 `unavailable`）：
   - `evaluate({subject, evaluatedAt, dueToken?})`：固定时钟重评；返回 `{status:'ok',subject,evaluatedAt,projection,newCandidates}` 或 `unavailable/invalid/stale-due`。
   - `projection({subject})`：读已持久化投影（同 ViewClient 结果）。
   - `due({subject})`：返回内部到期记录（含 opaque `dueToken/workKey/state/cancelReason/firedAt/version`，仅受信运行时可见）。
   - `candidates({subject})`：当前 `pending/claimed` 本地提示候选。
   - `history({subject})`：全部个人 `episodes/dues/intents` 历史（按当前授权）。
   - `claim({subject,intentKey,at})` / `accept({subject,intentKey,at})`：本地单候选 claim/接受回执；`accept` 幂等；冲突/已取消不伪造接受。
   - `setConnectivity({connectivity:'connected'|'disconnected',at})`：受信合成宿主上报部署源连接状态（不清/不改 canonical facts；断连由评估转 unknown）。
   - `runtime.req050().revoke({subject,source,at?})`（加法可选 `at`，旧调用不变）在既有 #66 撤权事务内同步取消风险；`grant`/采集命令沿用 #66。
3. `runtime.openView(subject).query({capability:'perception.risk.read', requirementId:'REQ-050'})`：真实 `ViewClient` 新增分支 → composition 绑定 `riskResolver`（store 双源授权 + 可选 `ports.access.mayRead` 仅可收窄）→ 返回 `RiskProjection`（无 scheduler token）；未授权/未知需求/未知 subject 统一 `unavailable`，分页/游标选择器 `invalid-request`，未知能力 `unsupported`。`runtime.req050Perception(subject)` 与 #66 `requirements.situation.read` 形状/行为保持不变。

### 已确认合成策略（fixture，不是产品默认）

| profileId / version / role | subject | 目标 selector | trigger / 显式窗口 | priority | 确认引用 |
| --- | --- | --- | --- | --- | --- |
| `req050-profile-a-initiator` / v1 / initiator | `A` | `['DEP-7','DEP-8']` | `immediate`，`sustainedWindowMs=null` | `attention` | `synthetic-confirmation:req050:a:initiator:immediate:v1` |
| `req050-profile-t-tester` / v1 / tester | `T` | `['DEP-7']` | `sustained`，`sustainedWindowMs=1800000`（样例 30 分钟） | `attention` | `synthetic-confirmation:req050:t:tester:sustained-30m:v1` |

两者 `confirmation.kind='synthetic-confirmed-policy'`、confirmedAt `2026-12-15T09:00:00+08:00`。风险查询/评估要求主体同时具有 `requirements` 与 `deployments` 当前 grant（REQ-050 工作台上下文 fail closed）；`T` 在测试 start 后由合成权威 `grant` 两源，依据 #66 语义两分区各递增至 generation 2、基线游标 `req-c0:g2`/`dep-c0:g2`、coverage `unknown`。`A` 初始 grant 不变。其他授权主体/目标不会继承这两条策略。

### 持久化表（同一 #66 SQLite，additive）

- `risk_subject_state(subject PK, last_evaluated_at_ms, last_evaluated_at, revision)`：个人评估时钟/修订。
- `risk_episode(subject, rule_key, target_id, episode_key, episode_seq, profile_id/version, role, trigger_kind, sustained_window_ms, confirmation_ref, status active|uncertain|cleared|revoked, started_at, continuity_since, continuity_interrupted, last_verified_at, truth, truth_reason, coverage, last_evaluated_at, ended_at, end_reason, cleared_at, revoked_at, notice_barred, eligibility, priority, attention_reason, evidence_json)`；`PK(subject,rule_key,target_id,episode_key)`、`UNIQUE(subject,target_id,episode_seq)`。
- `risk_due(due_token PK, work_key, subject, episode_key, profile_id, trigger_kind, due_at, state scheduled|fired|cancelled, created/updated, cancel_reason, fired_at, version)`。
- `risk_intent(intent_key PK, subject, episode_key, target_id, rule_key, profile_id/version, trigger_kind, channel='local-workbench-candidate', status pending|claimed|accepted|failed|uncertain|cancelled, priority, reason_code, attempt_count, version, created/updated, accepted_at, cancelled_at, cancel_reason)`；`UNIQUE(subject,episode_key,profile_id,trigger_kind,channel)`。
- `risk_source_state(partition_key PK, connectivity connected|disconnected, changed_at)`：仅部署源分区行的受信合成连接状态；无行时 fail closed 为 disconnected。

`source_partition/source_grant/requirement_fact/deployment_run_fact/source_event/source_notification/source_receipt` 列与 #66 行为未改；旧 #66 临时库重新打开时 `CREATE TABLE IF NOT EXISTS` 自动补建 `risk_*` 表，不迁移/不改既有行。风险评估写事务只写 `risk_*` 和 `source_grant` 撤权时既有逻辑；不改 canonical source 表。

## 固定时钟贯穿样例（独立预期 vs 实际断言）

环境与夹具：`tests/fixtures/risk-episode.mjs`、`tests/integration/risk-episode.test.mjs`；合成日期 `2026-12-15`，输入/证据时间为 `+08:00`，risk 投影的评估/到期/episode 时钟统一规范化为 UTC ISO（`Z`）。例如 SGT 10:00 → `2026-12-15T02:00:00.000Z`，10:30 → `02:30:00.000Z`，10:40 → `02:40:00.000Z`，11:10 → `03:10:00.000Z`。下表“实际”均由测试逐项 deepEqual/断言通过。

准备：fresh DB → `grant T requirements` → `grant T deployments` → `checkpoint(A,deployments)` gen2/cursor `dep-c0:g2`/coverage `unknown`。`dep-1`（A，gen2，expectedCursor `dep-c0:g2`，mode live）提交 #66 `status=ok` 两页普通分页：事件 seq1 `run:DEP-7:status:running:v6`（09:55）、seq2 `run:DEP-7:status:failed:v7`（10:00）、seq3 `run:DEP-8:status:succeeded:v2`（09:58）；facts DEP-7 failed v7、DEP-8 succeeded v2；`outcome=partial,cursor=dep-c0:g2,coverage=partial,events=3,notifications=1`。

### 主分支：10:00 失败 → 10:05 重试 running → 10:10 新失败 v9 → 10:30 到期 → 重启

| 固定时钟（评估 `evaluatedAt`） | 来源/命令（实际观察） | A 实际风险投影（`req050-profile-a-initiator`，immediate） | T 实际风险投影（`req050-profile-t-tester`，sustained 30min）与到期记录 |
| --- | --- | --- | --- |
| 未评估 | 初始 | 查询 `status=ok,evaluatedAt=null,risks=[],due=[],notificationCandidates=[]`，`version` 匹配 `rv1:[0-9a-f]{16}`；B/未知需求 `unavailable`，坏选择器 `invalid-request`，未知能力 `unsupported` | 同左（无策略执行时也不造状态） |
| 10:00 | `dep-1` 已提交 | `truth=true,reasonCode=target-failed,coverage=partial,limitations=['source-partial'],ruleVersion='req050-risk/v1',evaluatedAt=02:00:00.000Z`；`basisRefs=[req050:deployment-status:1:…running:v6, req050:deployment-status:2:…failed:v7]`；证据=[seq1 running v6 prior null @09:55 live, seq2 failed v7 prior running @10:00 live]；`episode={key:'req050:execution-exception:A:DEP-7:ep1',status:'active',startedAt:02:00:00.000Z,continuity:{status:'verified',verifiedSince:02:00:00.000Z,interrupted:false,lastVerifiedAt:02:00:00.000Z},endedAt:null,endReason:null,noticeBarred:false}`；`attention={eligibility:'eligible',priority:'attention',trigger:'immediate',reasonCode:'immediate-failure-eligible',nextDueAt:null,policy:POLICY_A,intent:pending}`；`due=[]`；`notificationCandidates=[{intentKey:'risk-intent:A:DEP-7:req050:execution-exception:A:DEP-7:ep1:req050-profile-a-initiator:immediate:local-workbench-candidate',status:'pending',trigger:'immediate',priority:'attention',reasonCode:'immediate-failure',attemptCount:0,createdAt=updatedAt=02:00:00.000Z,acceptedAt=null,cancelledAt=null,cancelReason=null}]`；评估 `newCandidates` 恰 1 条。`openView('A')`、`risk().projection('A')` 与评估返回投影 deepEqual | `truth=true,reasonCode=target-failed,evaluatedAt=02:00:00.000Z`，相同证据/规则/覆盖；`episode={key:'req050:execution-exception:T:DEP-7:ep1',status:'active',startedAt:02:00:00.000Z,continuity:{status:'verified',verifiedSince:02:00:00.000Z,interrupted:false,lastVerifiedAt:02:00:00.000Z},endedAt:null,endReason:null,noticeBarred:false}`；`attention={eligibility:'deferred',priority:'attention',trigger:'sustained',reasonCode:'awaiting-continuous-window',nextDueAt:02:30:00.000Z,policy:{profileId:'req050-profile-t-tester',profileVersion:1,role:'tester',trigger:'sustained',sustainedWindowMs:1800000,confirmationRef:'synthetic-confirmation:req050:t:tester:sustained-30m:v1'},intent:null}`；`notificationCandidates=[]`，评估 `newCandidates=[]`；`due=[{episodeKey:'req050:execution-exception:T:DEP-7:ep1',policyId:'req050-profile-t-tester',trigger:'sustained',dueAt:02:30:00.000Z,state:'scheduled',cancelReason:null,firedAt:null,createdAt:updatedAt:02:00:00.000Z}]`；内部 `risk.due('T')` 恰 1 条，`dueToken` 为 UUID、`state='scheduled'`、`workKey='risk-due:T:DEP-7:req050:execution-exception:T:DEP-7:ep1:req050-profile-t-tester:sustained'`。 |
| 10:00 重复评估 | 无新事实 | `newCandidates=[]`；候选数仍 1、历史 intents 仍 1。`claim`：`pending→claimed`，`attemptCount=1`；第二次 `claim` 返回 `{status:'conflict',state:'claimed'}`；`accept`：`claimed→accepted`，`attemptCount=1`、`acceptedAt=02:00:00.000Z`；再次 `accept`（即使 `at=10:05`）幂等返回同一 accepted intent；`candidates=[]`；查询投影 `attention.eligibility='eligible'`、`intent.status='accepted'`、`notificationCandidates=[]` | 再评估 `newCandidates=[]`，投影与首次 10:00 完全 deepEqual（同 version），due 仍 1 条且 token 不变。 |
| 10:05 | `dep-2`（gen2/live）`retryRunningRead`：page1 `DEP-7 running v8 @10:05`、page2 `DEP-9 succeeded v1 @09:50` → `outcome=partial,cursor=dep-c0:g2,events=2,notifications=0`；新增 seq4 `run:DEP-7:status:running:v8`、seq5 `run:DEP-9:status:succeeded:v1` | `truth=true,reasonCode='retry-not-verified-recovery'`（重试进行中不是已证恢复）；证据新增 `EV_RUNNING_8={seq:4,occurrenceKey:'run:DEP-7:status:running:v8',priorStatus:'failed',observedAt:'10:05+08:00',delivery:'live'}`；episode 仍 `ep1/active/startedAt=02:00:00.000Z/verifiedSince=02:00:00.000Z`；`attention.eligibility='eligible'`, `reasonCode='immediate-failure-already-notified'`, intent accepted；`newCandidates=[]` | `truth=true,reasonCode='retry-not-verified-recovery'`；同一 `ep1`，`startedAt=02:00:00.000Z`、`continuity.verifiedSince=02:00:00.000Z`；`attention.eligibility='deferred'`, `nextDueAt=02:30:00.000Z`；due 仍仅 1 条 `scheduled @02:30:00.000Z`，内部 dueToken 与 10:00 完全相同；`newCandidates=[]`。 |
| 10:10 | `dep-3`（gen2/live）`retryFailedRead`：page1 `DEP-7 failed v9 @10:10`、page2 `DEP-9 succeeded v1` 重复 → `outcome=partial,cursor=dep-c0:g2,events=1,notifications=1`；新增 seq6 `run:DEP-7:status:failed:v9`（prior `running`）；`source_event` 中 DEP-7 failed 行恰 `[seq2 failed:v7, seq6 failed:v9]` 两条独立业务事件 | `truth=true,reasonCode='target-failed'`；证据恰 `[EV_RUNNING_6, EV_FAILED_7, EV_RUNNING_8, EV_FAILED_9]`（`EV_FAILED_9={seq:6,occurrenceKey:'run:DEP-7:status:failed:v9',priorStatus:'running',observedAt:'10:10+08:00',delivery:'live'}`）；episode 仍 `ep1/active/startedAt=02:00:00.000Z/verifiedSince=02:00:00.000Z`；`attention.eligibility='eligible'`, intent accepted；`newCandidates=[]` | `truth=true,reasonCode='target-failed'`；同一 `ep1`，`startedAt=02:00:00.000Z`、`verifiedSince=02:00:00.000Z`、`lastVerifiedAt=02:10:00.000Z`；`attention.eligibility='deferred'`, `nextDueAt=02:30:00.000Z`；due 仍恰 1 条 `scheduled @02:30:00.000Z`，内部 dueToken 与 10:00 相同；`source_event` 未因 10:10 新失败重置 episode/due；`newCandidates=[]`，候选为空，历史 episodes 1 条 `episodeSeq=1, noticeBarred=false`。 |
| 10:30 | 不提交任何来源；仅固定时钟评估 | 再评估 `newCandidates=[]`，仍 `eligible`/accepted，`notificationCandidates=[]`，候选历史 intents=1 | 评估 `status=ok,evaluatedAt=02:30:00.000Z`；`newCandidates` 恰 1：`{intentKey:'risk-intent:T:DEP-7:req050:execution-exception:T:DEP-7:ep1:req050-profile-t-tester:sustained:local-workbench-candidate',targetId:'DEP-7',episodeKey:'…T:DEP-7:ep1',status:'pending',trigger:'sustained',priority:'attention',profileId:'req050-profile-t-tester',profileVersion:1,reasonCode:'sustained-window-matured',attemptCount:0,createdAt=updatedAt:02:30:00.000Z,acceptedAt=null,cancelledAt=null,cancelReason:null}`；投影：`truth=true`，episode `ep1/active/startedAt=02:00:00.000Z`、`continuity={verified,verifiedSince:02:00:00.000Z,interrupted:false,lastVerifiedAt:02:30:00.000Z}`；`attention.eligibility='eligible'`, `priority='attention'`, `trigger='sustained'`, `reasonCode='sustained-window-matured'`, `nextDueAt=null`, `policy=POLICY_T`, `intent=pending 候选`；`due=[{…,dueAt:02:30:00.000Z,state:'fired',cancelReason:null,firedAt:02:30:00.000Z,updatedAt:02:30:00.000Z}]`；内部 due 仍同 1 token，状态 `fired`；`candidates=[同一 pending]`。**评估前后 `source_event/source_notification/deployment_run_fact/source_partition` 逐行 deepEqual，无新业务事件/通知/事实/水位。** |
| 重启前保存 | 查询 T/A | A 查询投影已含 accepted | T 查询投影保存 `projT1030`（含 pending 候选、fired due）。 |
| 关闭→重开同一 SQLite（T 仍 pending） | 新 managed runtime，无新 grant/来源命令 | 重开查询 A 与重启前 deepEqual；评估 10:30 `newCandidates=[]`，历史 intents 仍 1，`candidates=[]` | 重开查询 T 与 `projT1030` deepEqual；`candidates=[同一 pending 候选]`；`history.intents.length=1`；再评估 10:30 `newCandidates=[]`，投影候选仍 1 条且 `intentKey` 相同；`history.intents.length=1`；due 仍 1 条 fired。 |
| 本地接受→再次重启 | `accept(T, intentT, at:10:30)` → `status='ok', intent.status='accepted', attemptCount=1, acceptedAt=02:30:00.000Z` | 查询 A 仍 accepted；再次重启后查询 A 仍 accepted | 查询 T `attention.intent.status='accepted'`、`notificationCandidates=[]`；再次重启后 T 仍 accepted、候选空；11:10 再评估 `newCandidates=[]`、intent accepted、历史 intents=1、dues=1、候选空、投影 `notificationCandidates=[]`。 |

### 恢复分支（10:20）：取消到期与未交付候选，保留失败历史，旧 10:30 timing 不触发

准备与主分支相同，10:00 A/T 评估后：A 保持 pending（未 accept），T due token D1 scheduled。10:20 `dep-2` `recoveryRead`（page1 `DEP-7 succeeded v8 @10:20`、page2 `DEP-9 succeeded v1`）→ `status=ok,outcome=partial,cursor=dep-c0:g2,coverage=partial,events=2,notifications=0`；新增 seq4 `run:DEP-7:status:succeeded:v8`（prior `failed`）。

| 顺序 | 对象 | 实际观察 |
| --- | --- | --- |
| 10:20 评估 | A | `newCandidates=[]`；`truth=false,reasonCode='target-recovered',evaluatedAt=02:20:00.000Z,lastKnown=null`；证据 `[EV_RUNNING_6, EV_FAILED_7, EV_SUCCEEDED_8]`（`EV_SUCCEEDED_8={seq:4,occurrenceKey:'run:DEP-7:status:succeeded:v8',priorStatus:'failed',observedAt:'10:20+08:00',delivery:'live'}`）；episode `ep1/status='cleared'/startedAt=02:00:00.000Z/endedAt=02:20:00.000Z/endReason='cleared'/noticeBarred=false/continuity={status:'uncertain',verifiedSince:null,interrupted:false,lastVerifiedAt:02:00:00.000Z}`；`attention={eligibility:'ended',priority:'none',trigger:'immediate',reasonCode:'verified-recovery',nextDueAt:null,intent:{status:'cancelled',cancelReason:'cleared',cancelledAt:02:20:00.000Z,acceptedAt:null}}`；`notificationCandidates=[]`；`candidates=[]`。 |
| 10:20 评估 | T | `newCandidates=[]`；`truth=false,reasonCode='target-recovered'`；证据同上；episode `ep1/status='cleared'/startedAt=02:00:00.000Z/endedAt=02:20:00.000Z/endReason='cleared'`；`attention={eligibility:'ended',priority:'none',reasonCode:'verified-recovery',nextDueAt:null,intent:null}`；`due=[{episodeKey:'…T:DEP-7:ep1',policyId:'req050-profile-t-tester',trigger:'sustained',dueAt:02:30:00.000Z,state:'cancelled',cancelReason:'cleared',firedAt:null,createdAt:02:00:00.000Z,updatedAt:02:20:00.000Z}]`；内部 due 仍同 1 token D1，`state='cancelled',cancelReason='cleared',firedAt=null`；`candidates=[]`；`history.episodes.length=1,status='cleared',endedAt=02:20:00.000Z`；`history.dues.length=1,state='cancelled'`；`history.intents.length=0`。 |
| 10:20 评估后 | canonical | `DEP-7` failed 业务事件仍 1 条；评估前后完整 source 行快照相等（风险评估不写 canonical）；失败历史/恢复事件均在 canonical 与证据中。 |
| 10:30 旧 timer | T with D1 | `{status:'stale-due',reason:'cleared'}`；候选仍空、due 仍为上述 cancelled 相同记录。 |
| 10:30 正常重评 | T | `status=ok,newCandidates=[]`；`truth=false`，episode 仍 `cleared`、`endedAt=02:20:00.000Z`（不被重评改写）、证据含全部失败/成功事件；`attention.eligibility='ended',priority='none'`；due 仅 1 条 canceled；`notificationCandidates=[]`；source 快照仍相等。 |

### 撤权分支（10:15）：旧计时立即无效，重授/新基线不重播

准备主分支 10:00（T due D1 scheduled；A未在本分支评估）。10:15 `store.revoke({subject:'T',source:'deployments',at:T10:15}) → {status:'ok'}`。

| 顺序 | 实际观察 |
| --- | --- |
| 10:15 撤权即生效 | A 的部署 checkpoint：gen3、coverage `unknown`、cursor 重置基线；T 的部署 checkpoint `unavailable`；`openView('T').query(riskQuery)`、`requirements.situation.read`、`risk.projection/due/candidates/history/evaluate`（含旧 token D1 与正常评估）全部 `unavailable`。原始 `risk_due` T 行：`[state='cancelled',cancel_reason='revoked',fired_at=null,updated_at=02:15:00.000Z]`；`risk_episode` T 行：`[status='revoked',notice_barred=1,end_reason='revoked',revoked_at=02:15:00.000Z,attention_reason='authorization-revoked']`（`truth='unknown',truth_reason='authorization-revoked'`）；`risk_intent` T 计数 0。 |
| 10:30（未重授）旧 timer D1 | `risk.evaluate({subject:'T',evaluatedAt:10:30,dueToken:D1}) → {status:'unavailable'}`；T 的查询/记录仍 fail closed。 |
| 10:40 重授 deployments | `grant(T,deployments) → ok`；部署 checkpoint gen4、cursor `dep-c0:g4`、coverage `unknown`；requirements 仍 gen2。旧 token D1 评估 → `{status:'stale-due',reason:'revoked'}`；`candidates=[]`；`due` 仍仅 cancelled/revoked/firedAt null。新基线前查询投影 `status=ok,risks=[],due=[cancelled/revoked/firedAt=null],notificationCandidates=[]`（无可执行风险/候选，due 历史保留；`revoked` 行不进当前风险投影）。 |
| 10:41 新基线读取 | `dep-reauth` subject T、gen4、expectedCursor `dep-c0:g4`、live、`freshBaselineRead`（page1 `DEP-7 failed v7`、page2 `DEP-8 succeeded v2` @10:41）→ `status=ok,outcome=partial,cursor=dep-c0:g4,coverage=partial,events=0,notifications=0`（同版本/状态重复，不造新事件）。 |
| 10:45 新基线后评估 | `status=ok,newCandidates=[]`；`truth=true,reasonCode='target-failed'`；同一 `episodeKey='req050:execution-exception:T:DEP-7:ep1'`, `status='active'`, `startedAt=02:00:00.000Z`, `noticeBarred=true`；`continuity={status:'verified',verifiedSince:02:45:00.000Z,interrupted:true,lastVerifiedAt:02:45:00.000Z}`（不累计撤权/缺口间隔）；`attention.eligibility='suppressed',priority='none',reasonCode='reauthorization-baseline-no-replay',nextDueAt=null,intent=null`；`due=[{state:'cancelled',cancelReason:'revoked',dueAt:02:30:00.000Z}]`，无新 due；`notificationCandidates=[]`；查询投影与评估投影 deepEqual；`history.episodes.length=1,revokedAt=02:15:00.000Z,noticeBarred=true`；`history.intents.length=0`。 |
| 11:10 旧 timer / 正常评估 | 旧 token D1 → `{status:'stale-due',reason:'revoked'}`；正常评估 `status=ok,newCandidates=[]`，due 仍仅 1 条 cancelled、候选空、intents=0；`source_event` 计数与撤权前相同（风险/重授路径未造业务事件）。 |

### 断连/重连分支：unknown 不清除不升级阻塞，重连后仅累计新连续窗口

准备主分支 10:00；A 的 intent 在 10:00 已 accept；T due D1 scheduled；保存完整 source 行快照 `sourceBeforeDisconnect` 与 situation 快照（status ok、deployment outcome failed/coverage partial）。10:10 `setConnectivity({connectivity:'disconnected',at:T10:10}) → {status:'ok',connectivity:'disconnected',changedAt:02:10:00.000Z}`。

| 顺序 | 对象 | 实际观察 |
| --- | --- | --- |
| 10:10 断连评估 | A | `newCandidates=[]`；`signal.truth='unknown',reasonCode='source-disconnected',coverage='partial',lastKnown={truth:'true',evaluatedAt:02:00:00.000Z}`；证据仍 `[EV_RUNNING_6,EV_FAILED_7]`；episode `ep1/status='uncertain'/startedAt=02:00:00.000Z/endedAt=null/endReason=null/continuity={status:'uncertain',verifiedSince:null,interrupted:true,lastVerifiedAt:02:00:00.000Z}`；`attention.eligibility='unknown',priority='attention',reasonCode='source-disconnected',nextDueAt=null,intent.status='accepted',intent.acceptedAt=02:00:00.000Z`；风险对象/信号上均无 `blocked` 字段；`notificationCandidates=[]`；查询投影与评估 deepEqual。 |
| 10:10 断连评估 | T | `newCandidates=[]`；`truth='unknown',reasonCode='source-disconnected',lastKnown={truth:'true',evaluatedAt:02:00:00.000Z}`；episode `uncertain/startedAt=02:00:00.000Z/endedAt=null/endReason=null`；`attention.eligibility='unknown',priority='attention',nextDueAt=null,intent=null`；`due=[{state:'cancelled',cancelReason:'continuity-uncertain',firedAt:null,...dueAt:02:30:00.000Z}]`；内部 due D1 `cancelled/continuity-uncertain`；候选空。 |
| 10:30 / 10:35 断连中 | T | 10:30 带旧 token D1 → `{status:'stale-due',reason:'continuity-uncertain'}`；正常评估 10:35 `status=ok,newCandidates=[]`，仍 `truth='unknown'`、`lastKnown` 同上、episode `uncertain/endedAt=null`、due 仍仅 1 条 cancelled、`notificationCandidates=[]`；不因跨过 10:30 而成熟/清除/升级。 |
| 断连期间 | canonical/situation | `source_event/source_notification/deployment_run_fact/source_partition` 与 `sourceBeforeDisconnect` deepEqual；situation 仍 `status=ok,deployment.outcome='failed',coverage='partial'`；无 blocked/业务事件。 |
| 10:40 重连 | `setConnectivity({connectivity:'connected',at:T10:40}) → ok/connected/changedAt=02:40:00.000Z` | 仍无来源提交（facts 仍 failed v7，连接恢复）。 |
| 10:40 重连评估 | A | `newCandidates=[]`；`truth='true',reasonCode='target-failed',lastKnown=null`；同一 `ep1/status='active'/startedAt=02:00:00.000Z`；`continuity={status:'verified',verifiedSince:02:40:00.000Z,interrupted:true,lastVerifiedAt:02:40:00.000Z}`；`attention.eligibility='eligible',reasonCode='immediate-failure-already-notified',intent.status='accepted',nextDueAt=null`；历史 intents=1、候选空（不重发初次提示）。 |
| 10:40 重连评估 | T | `newCandidates=[]`；`truth='true',reasonCode='target-failed'`；同一 `ep1/status='active'/startedAt=02:00:00.000Z`；`continuity={verified,verifiedSince:02:40:00.000Z,interrupted:true,lastVerifiedAt:02:40:00.000Z}`；`attention.eligibility='deferred',reasonCode='awaiting-continuous-window',nextDueAt=03:10:00.000Z`；`due` 两条：`[cancelled,@02:30,continuity-uncertain]`、`[scheduled,@03:10,cancelReason:null]`；内部新 scheduled token D2≠D1 且为 UUID、dueAt=03:10:00.000Z；`candidates=[]`。 |
| 11:10 新到期 | T with D2 | `risk.evaluate({subject:'T',evaluatedAt:T11:10,dueToken:D2}) → status=ok,newCandidates` 恰 1：同 `intentKey=INTENT_T`、`status='pending'`、`reasonCode='sustained-window-matured'`、`createdAt=03:10:00.000Z`；投影：episode `ep1/startedAt=02:00:00.000Z/verifiedSince=02:40:00.000Z`；`attention.eligibility='eligible',reasonCode='sustained-window-matured'`；due `[cancelled,@02:30,firedAt:null]`、`[fired,@03:10,firedAt=03:10:00.000Z]`；`notificationCandidates=[新候选]`；查询投影 deepEqual。 |
| 11:10 旧 token / 11:20 | T | 11:10 带旧 D1 → `{status:'stale-due',reason:'continuity-uncertain'}`（即使新 due 已触发也不复活）；11:20 正常评估 `newCandidates=[]`，候选投影仍 1 条同 intentKey；`history.intents.length=1,dues.length=2`；完整 source 快照仍等于 `sourceBeforeDisconnect`。 |

### 跨目标隔离分支：另一目标恢复不解除本目标

10:00 `dep-both` `twoTargetFailureRead`：page1 `DEP-7 running v6`、page2 `DEP-7 failed v7 + DEP-8 failed v1` → `status=ok,outcome=partial,events=3,notifications=2`；seq1 running v6、seq2 failed v7、seq3 `DEP-8 failed v1 @10:00`。A 的评估：`risks=[DEP-7,DEP-8]`（按 target 排序），`newCandidates=[{targetId:'DEP-7',intentKey:INTENT_A_7},{targetId:'DEP-8',intentKey:INTENT_A_8}]`；episodes 分别 `ep1` 各目标；两信号均 `truth=true`。A 只接受 `DEP-7` intent；`DEP-8` 保持 pending。T 评估：`risks` 仅 `['DEP-7']`（策略不含 DEP-8），1 条 due token D1 @10:30 scheduled。

10:10 `dep-8-ok` `otherTargetRecoveryRead`：page1 `DEP-8 succeeded v2 @10:10`、page2 `DEP-9 succeeded v1` → `events=2,notifications=0`（seq4 DEP-8 succeeded v2，seq5 DEP-9 succeeded）。A 评估：`newCandidates=[]`、`notificationCandidates=[]`；`DEP-7` 仍 `truth=true,reasonCode='target-failed'`, episode `ep1/active/startedAt=02:00:00.000Z/endedAt=null`, `attention.eligibility='eligible',intent.status='accepted',intentKey=INTENT_A_7`；`DEP-8` `truth=false,reasonCode='target-recovered'`, episode `ep1/cleared/endedAt=02:10:00.000Z/endReason='cleared'`, `attention.eligibility='ended',priority='none',intent.status='cancelled',cancelReason='cleared',intentKey=INTENT_A_8`；候选空。T 10:10 评估：`risks` 仍仅 DEP-7、`truth=true`、`eligibility='deferred'`、`nextDueAt=02:30:00.000Z`；due 仍 1 条 scheduled 同 token D1。

10:30 T 评估：`newCandidates` 恰 1 条 `INTENT_T, targetId='DEP-7'`；A 再评估 `newCandidates=[]`，`DEP-7` 仍 `active/true/eligible/accepted`，`DEP-8` 仍 `cleared/false`；`history.episodes=[['DEP-7','active'],['DEP-8','cleared']]`；source 中 DEP-7 事件/事实与恢复前一致且 failed 仍 1 条 `failed v7`（`runs` DEP-7 仍 `failed`）。

### 无策略/无目标覆盖（不设默认阈值）

- 新 DB：`grant U requirements/deployments`（U 无确认 profile）；`dep-u1` 提交主分支首次失败后，评估 U at 10:00 与 11:10 均 `status=ok,newCandidates=[],risks=[],due=[],notificationCandidates=[]`；`due(U)={status:'ok',dues:[]}`、`candidates(U)={status:'ok',candidates:[]}`、`history(U)={status:'ok',episodes:[],dues:[],intents:[]}`；`openView('U').query(riskQuery)` 与评估投影 deepEqual。未授权的 T 查询 `unavailable`、评估 `unavailable`。
- 新 DB：仅授权 T（无 A 评估）并提交仅 `DEP-8 failed v1`（`onlyOtherTargetFailureRead`）：T at 10:00/10:30 均 `status=ok,newCandidates=[],risks=[],due=[],notificationCandidates=[]`、`due(T)` 空；T 不因 DEP-8 继承 30min 或其他默认规则。同一事实下 A（已确认覆盖 DEP-8 的 immediate 策略）评估 10:00 `newCandidates=[INTENT_A_8]`、`risks` 仅 DEP-8、`attention.trigger='immediate',policy=POLICY_A`、`due=[]`，证明策略按主体/目标选择器而非全局阈值。

### 新周期分支：已证解除后再次发生 → 新 episode 与新提示

主分支 10:00（A accept、T due D1 scheduled）→ 10:20 恢复（两者 cleared；T D1 canceled/cleared，候选空）→ 10:40 `dep-3` `newFailureAfterRecoveryRead`：`DEP-7 failed v9 @10:40` 在 `succeeded v8` 之后（`events=1,notifications=1`；失败事件 `run:DEP-7:status:failed:v9` priorStatus `succeeded`）。A 评估 10:40：`newCandidates` 1 条，新 `intentKey=risk-intent:A:DEP-7:req050:execution-exception:A:DEP-7:ep2:req050-profile-a-initiator:immediate:local-workbench-candidate`，`reasonCode='immediate-failure'`；episode `ep2/active/startedAt=02:40:00.000Z/verifiedSince=02:40:00.000Z/noticeBarred=false`，`eligibility='eligible'`，intent pending；证据末条 `run:DEP-7:status:failed:v9, priorStatus:'succeeded', observedAt:'10:40+08:00'`；`history.episodes=[(1,EPISODE_A_7,'cleared'),(2,ep2A,'active')]`，`history.intents=[(EPISODE_A_7,'accepted'),(ep2A,'pending')]`。

T 评估 10:40：`newCandidates=[]`，episode `ep2T='…T:DEP-7:ep2'` active startedAt/verifiedSince `02:40:00.000Z`，`eligibility='deferred'`，`nextDueAt=03:10:00.000Z`；due 两条：`[ep1,cancelled,@02:30]`、`[ep2T,scheduled,@03:10]`；旧 D1 在 11:10 带旧 token 返回 `{status:'stale-due',reason:'cleared'}`。11:10 正常评估 T：`newCandidates` 1 条新 `intentKey=risk-intent:T:DEP-7:…:ep2:req050-profile-t-tester:sustained:local-workbench-candidate`，`episodeKey=ep2T, createdAt=03:10:00.000Z`；due `[ep1,cancelled,@02:30]`、`[ep2T,fired,@03:10]`；`notificationCandidates=[新候选]`；查询投影 deepEqual；`history` episodes=2、dues=2、intents=1（ep2T）。证明仅已验证 clearance 后的新失败才新周期。

### 并发/锁分支

- 同一临时 SQLite 由两个各自 `start()` 的受管 runtime 打开（独立 owner 连接）。10:00 评估 T 创建 scheduled due；10:30 runtime1 带 token 评估 → `newCandidates=1`；runtime2 随后 10:30 评估 → `newCandidates=[]`，投影候选仍恰 1 条同 `INTENT_T`，due 仅 1 条 fired@02:30:00.000Z；runtime2 重放已 fired token → `{status:'stale-due',reason:'already-fired'}`；原始 `risk_intent` T 计数 1、`risk_due` T 计数 1；runtime2 `accept` 后 runtime1 候选空、查询投影 intent accepted。
- 外部 `DatabaseSync` 连接 `PRAGMA busy_timeout=0; BEGIN IMMEDIATE` 持锁；runtime 在 10:30 带 token 评估抛 `ERR_SQLITE_ERROR`, `errcode=5`, `errstr=/locked/`；`risk_due` 行（state/cancel_reason/fired_at/version）、`risk_intent` 行、`risk_subject_state`（last_evaluated_at/revision）与锁前完全一致；runtime 查询投影仍等于持久化投影；外部 `ROLLBACK` 后重试同 token 评估成功，`newCandidates=1`、due fired 1、历史 intents 1（无半提交/重复）。

## 变异验证（生产代码实际修改 → rebuild → 测试应 FAIL → 恢复）

临时变异脚本仅在测试期间替换已提交生产文件，逐次 `node <bundled pnpm> build` 后运行 `node --test tests/integration/risk-episode.test.mjs`，每次恢复原文并 rebuild；脚本未提交。最终恢复后 `restoredPass=8,restoredFail=0,exit=0`。

| 编号 | 变异（生产实现） | 实际结果（exit/失败数） | 被捕获的独立断言/测试（实际失败名摘要） |
| --- | --- | --- | --- |
| M1 | 领域求值：每个新失败都使 `reestablished` 为真，重试/新失败重置已验证连续性锚点 | exit 1，pass 6 / fail 2 | 主 fixed-clock 样例（10:10 仍要求 verifiedSince=02:00、startedAt 保持）与断连重连（连续性锚点错误）。 |
| M2 | 领域求值：将 `disconnected` 分类为 `cleared/target-recovered`（断连当恢复） | exit 1，pass 7 / fail 1 | 断连反例测试（unknown/lastKnown/uncertain/不解除断言失败）。 |
| M3 | 领域求值：持续 due 用 `startedAtMs + window` 而非已验证连续性锚点 `continuitySinceMs + window` | exit 1，pass 7 / fail 1 | 断连重连测试（重连后 due 应为 11:10 而非从 10:00 起算立即成熟）。 |
| M4 | 领域求值：scheduled due 到期边界从 `nowMs >= dueAtMs` 改为 `nowMs > dueAtMs` | exit 1，pass 3 / fail 5 | 主样例 10:30、断连 11:10、跨目标 10:30、并发 10:30、新周期 11:10 的精确到期/候选断言。 |
| M5 | 领域求值：移除恢复分支 `pauseOpenAttention(cleared,'cleared')`，不取消 due/pending | exit 1，pass 5 / fail 3 | 恢复分支（due 仍 scheduled、旧 timer 未 stale）、跨目标（DEP-8 pending 未取消）、新周期（旧 due 未取消）。 |
| M6 | SQLite owner：撤权 SQL 将 due 置回 `state='scheduled'` 而非 `cancelled` | exit 1，pass 7 / fail 1 | 撤权分支（原始 risk_due 断言、旧 timer/新基线行为）。 |
| M7 | 领域求值：移除 target 隔离，prior episode 选择改为跨所有 target | exit 1，pass 4 / fail 4 | 主样例、恢复、断连、跨目标测试（目标/episode 状态串扰失败）。 |
| M8 | 领域求值：移除 intent 去重/稳定身份（忽略已有 stage intent，intentKey 附加当前时间） | exit 1，pass 2 / fail 6 | 主样例重复/重启不重复提示、断连/重连、跨目标、无默认策略、并发单 intent、新周期测试失败。 |

## 改动文件（相对 base `9724f84`）

| 文件 | 变更 |
| --- | --- |
| `packages/contracts/src/view.ts`（改） | 加法公开风险 DTO：`RiskProjection/RiskProjectionItem/RiskEvidenceView/RiskIntentView/RiskDueSummary/RiskAttentionView` 等及 `RiskQueryResult`，并入 `ViewQueryResult`；既有 Situation/Context/Delta 形状不变。 |
| `packages/contracts/src/risk.ts`（新） | 纯域与持久化 owner 之间经 DI 交换的共享记录/策略/计划类型及 `RiskDomainPort`；常量 `RISK_RULE_KEY='execution-exception'`、`RISK_RULE_VERSION='req050-risk/v1'`、`RISK_CHANNEL='local-workbench-candidate'`。 |
| `packages/contracts/package.json`（改） | 仅增加私有导出 `./risk`（同 #66 `./sources`）；无依赖/锁文件变更。 |
| `packages/worknerve/src/domains/perception/risk-episode.ts`（新） | 不可变已确认合成策略/`usableRiskPolicies` fail-closed；纯 `evaluateRiskEpisode` 状态机/到期/意图计划；纯 `projectRiskView` 投影/版本；`riskIntentView`。无存储/模型/系统时钟/随机数。 |
| `packages/worknerve/src/infrastructure/req050-risk.ts`（新） | 同库 `risk_*` 表 schema/seed、授权读取、固定时钟评估→领域计划原子持久化、投影/到期/候选/历史查询、claim/accept CAS、连通性状态、`revokeRiskSubject`（撤权事务内调用）。 |
| `packages/worknerve/src/infrastructure/req050-store.ts`（改） | `seed` 调用 `seedRiskSchema`；`createReq050Store(database, riskDomain)` 装配 risk owner 并暴露 `store.risk`；`revoke` 接受可选 `at` 并在现有撤权事务内调用 `revokeRiskSubject`；#66 源方法/schema 不变。 |
| `packages/worknerve/src/infrastructure/sqlite-foundation.ts`（改） | `openReq050Store(path, riskDomain)` 透传 composition 注入的领域端口；连接/WAL/FULL/FK/busy_timeout 校验不变。 |
| `packages/worknerve/src/composition/index.ts`（改） | 装配 `req050RiskDomain`（纯域函数注入基础设施）；`req050().risk()` 受信 facade；`riskResolver` 接入 `openView`，可选 `ports.access.mayRead` 收窄。 |
| `packages/worknerve/src/capabilities/index.ts`（改） | `ViewClientOptions.risk` 与 `perception.risk.read` 能力分支：拒绝分页/游标选择器、授权后返回投影、generation/abort 处理，不暴露 scheduler token。 |
| `packages/worknerve/src/domains/context/snapshot.ts`（改，最小类型完整性） | `describeViewSnapshotData` 对新增 `risks` 变体保持保守 total（合并 limitations，不宣称 complete）；既有 Snapshot/Delta 投影行为不变。 |
| `tests/fixtures/risk-episode.mjs`（新） | 公开合成 fixture：固定 SGT 时刻/UTC ISO 映射、合成 run 观测、两页读单元、重试/恢复/双目标/新失败读单元、命令构造器。 |
| `tests/integration/risk-episode.test.mjs`（新） | 8 个从受管生产入口到 ViewClient/risk facade/原始 SQLite 的集成与反例测试（主样例/恢复/撤权/断连/跨目标/无策略/并发锁/新周期）。 |
| `docs/reports/WN-M3-RISK-EPISODE.md`（新，本报告） | 实施、固定时钟预期/实际、到期记录、重启对照、反例/变异、限制与交棒。 |

未改动：根配置、CI、锁文件、依赖清单（仅 contracts 包 exports 增加 `./risk`）、`r101-store.ts`、`delta-store.ts`、`source-isolation` 既有测试、#10 封存域、冻结资产、权威设计正文。

## 实际命令与结果

环境：Windows；Node `v26.15.0`；工作区离线依赖；仓库自带 bundled pnpm `12.27.0`（`C:\Users\lmj\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs`；本 shell 的全局 `pnpm.ps1` 无输出空操作，故用 bundled pnpm，不改环境/配置）。以下 `$pnpm` 指该 `node <pnpm.mjs>`。全部在 worktree `D:\itemPerson\dsh-worknerve-wt\m3-risk-episode` 运行。

| 命令（实际执行） | 结果 |
| --- | --- |
| `$pnpm typecheck` | **PASS**（exit 0；`tsc -p tsconfig.json` 无错误） |
| `$pnpm build` | **PASS**（exit 0；Nx 4 projects：contracts/presentation/core/dsh-plugin） |
| `$pnpm architecture-check` | **PASS**（exit 0；source/bundle/package/workflow 等 36/36 tests pass；DI 后确认 infrastructure 不 import domain） |
| `node --test tests/integration/risk-episode.test.mjs` | **PASS**（exit 0；8 tests / 8 pass / 0 fail，约 2.6s） |
| `node --test tests/integration/source-isolation.test.mjs` | **PASS**（exit 0；#66 11/11 pass，约 2.8s；无回归） |
| `$pnpm test:integration` | **PASS**（exit 0；359 tests / 359 pass / 0 fail / 0 skipped，约 27.9s；含 #66 与新 #67 8 例） |
| 临时变异脚本 `node "$env:TEMP\wn-risk-mutate.mjs"`（M1–M8） | **PASS（预期 FAIL 全部被捕获）**：M1 fail2、M2 fail1、M3 fail1、M4 fail5、M5 fail3、M6 fail1、M7 fail4、M8 fail6；`MUTATION_ALL_CAUGHT=true`；恢复后 `restoredPass=8,restoredFail=0,exit=0` |
| `$pnpm test`（整包脚本）/ `$pnpm test:foundation` / `$pnpm test:handover` / `test:browser` / `test:host` | **NOT RUN**（本切片只运行上述 typecheck/build/architecture/integration/定向与变异；不声称这些门禁结果） |

## 已知失败、未测与残余限制

- 无已知实现失败/回归；以上为合成 fixture + 临时 SQLite + 固定显式时钟的自测，**不是独立验收**。
- 仅实现 REQ-050 合成样例的策略：A immediate、T sustained 30min；策略为代码内不可变已确认 fixture，无 Profile 预览/确认/编辑/撤销 UI，无其他角色（需求负责人/门槛/交付影响）策略，不实现 deadline/prerequisite/dependency 等其他信号，不建通用规则引擎/DSL。
- 只做本地 Workbench 候选与本地 `claim/accept` 回执；无真实外部通知渠道、无真实宿主 UI/浏览器渲染/动画/at-most-once 外部投递认证；无 seen/dismiss/查看清除/多端已读同步/冷却/升级策略；已 accepted 的提示不可外部召回，仅本地状态保持历史。
- 断连是受信合成控制 `setConnectivity`（宿主/源运行状态），未接真实 Adapter 连接探测、超时或真实网络故障；断连期间保留 lastKnown 并在重连后按新评估时刻重新起算持续窗口；真实断连检测延迟/休眠/系统时钟跳变未实测。
- `risk` 投影依赖 `requirements`+`deployments` 双当前 grant（REQ-050 工作台上下文）。撤权/重授在 #66 共享分区上递增 generation；被撤权主体立即失效/取消，但**同一分区其他仍获准主体**的已持久化投影不会因他人撤权自动重算，直到其下一次 `evaluate`（此时 coverage unknown 会派生 uncertain/lastKnown，需重新基线）。这沿 #66 分区 generation 重置语义并作为本切片残余限制记录，独立复核若要求自动跨主体失效/重投影需在后续整改明确设计。
- 投影的 `evaluatedAt`/`startedAt`/`dueAt`/`episode` 时钟统一规范化为 UTC ISO；`signal.evidence[].observedAt` 保留来源原始偏移字符串（如 `+08:00`）；不把 observedAt 当评估时钟。`version/stamp` 是派生内容/评估时钟哈希，不产生业务事件，不是权限票据。
- `risk_due.due_token` 是应用层随机 UUID 调度器 token，不出现在 Workbench 投影；`risk().due/history` 是受信运行时 facade。没有后台 timer 调度器/优先队列/跨进程 worker；由受信调用方以固定时钟触发 `evaluate`，测试中的“timer”以旧 token 调用来模拟。未测真实定时器抖动、长期运行性能、500 需求负载、断电/进程强杀（仅 close/reopen、双连接竞争、外部 SQLite 锁回滚）。
- 未改 #49 `r101-store.ts`/R-101 切片；本切片沿用 #66 的同一 SQLite owner 纪律与受管生命周期作为 #49 持久进度基础，不声称新增 #49 内核模块。
- 未更新权威设计正文；本次为已授权 #67 切片的实现/测试/工程报告，不改变阶段/产品验收或冻结资产。

## 下一步建议

1. 由 lead 更新任务/评审材料（push 分支、PR/评论由协调者执行；本实施者未调用 GitHub 写接口）；绑定 base `9724f848…`、功能/测试 head `cb18a45…`、最终文档 head（最终回报给出）与测试环境，安排独立复核从 issue #67 原验收与 PER/DD06 原文独立确定预期，实际运行上述命令并主动检验反例（特别关注重试 running 的连续性解释、断连重连窗口、撤权/重授不重播、跨目标隔离及跨主体 generation 残余）。
2. 若独立复核要求返工，在本任务/`codex/m3-risk-episode` 分支同一 attempt 继续整改；不自行合流/main/领下一项。
3. 后续阶段若要接真实宿主/通知渠道/策略 Profile 闭环或更大范围感知规则，需另行授权与设计，不在本切片内扩大。

## 交棒信息（最终回报同步给出）

- 状态：候选可审（review-ready，非 accepted）；branch `codex/m3-risk-episode`；base `9724f84807032ba7049c024e80bc6a2ba9f76450`；生产提交 `72b4cfe`（完整 SHA 见最终回报）；测试提交 `cb18a45`（完整 SHA 见最终回报）；最终 HEAD=本报告提交（完整 SHA 见最终回报）。
- 执行窗口：Asia/Singapore 2026-12-15 14:44 开始，结束实际时间见最终回报；全程在 02:00–20:00 允许窗口内；未 spawn 子 Agent、未 GitHub 写、未改 main/其他 worktree。
- 可得用量：Unknown（本子会话未获得 token/配额计量遥测）。
- 失败反例/剩余缺口/未测项：见上两节；无已知测试失败，未测项不得推定为通过。
