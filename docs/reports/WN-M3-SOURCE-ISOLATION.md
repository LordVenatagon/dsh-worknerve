# WorkNerve #66 · M3 双源采集的部分失败隔离与恢复 · 实施与自测报告

## 任务、授权、基准与候选状态

- 任务：`WN-M3-SOURCE-ISOLATION` / [#66](https://github.com/LordVenatagon/dsh-worknerve/issues/66)；父目标 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。协调者 root `lead` 登记 intake 为 issue #66 comment 7725116683；attempt `m3-source-isolation-01`。
- 执行身份：单一实施写入者 `source-isolation-implementer`（不 spawn 子 Agent、不调用 GitHub 写接口、不 push/PR/合并、不修改 main 或其他工作树）。
- 工作区：隔离 git worktree `D:\itemPerson\dsh-worknerve-wt\m3-source-isolation`；分支 `codex/m3-source-isolation`。
- 实际 base：`4a283de9fe28d8fe4893d7dd88323ca6ab015139`（main，Merge PR #91）。
- 本地分步提交（均基于 base，无 rebase/reset/强推）：
  - `884df3a` `feat(m3): isolate synthetic REQ-050 requirement and deployment sources (#66)`：生产实现与共享类型。
  - `9c9df9a` `test(m3): cover dual-source partial recovery, isolation and revocation (#66)`：公开合成 fixture 与集成测试。
  - `5833c2f` `test(m3): verify deployment failure first still allows requirement reschedule (#66)`：补充“部署源先失败、需求源随后仍提交改期”的反向顺序回归。
  - 功能/测试 head：`5833c2fcb1949a66b85e282a1242ab6e0b44c98b`。本报告为后续文档提交；候选最终 head 为该文档提交，完整 SHA 在最终回报中给出。
- 范围：仅使用公开合成数据 REQ-050 / DEP-7 / DEP-8，不接真实企业平台、不使用真实凭据、不加载外部 executor、不另建 SDK、不涉及 #10 封存域、不发布/部署。**本报告只交付 #66 实施与自测证据，候选可审；不签发独立 PASS、阶段验收或产品验收。**
- 执行窗口：本轮全部工作在 2026-12-15 Asia/Singapore 13:52–14:2x 内完成，处于 02:00–20:00 允许窗口；无子 Agent、无额外模型请求并发自增。

## 原目标与交付摘要

在 #49 R-101 单链分页失败之外，用 REQ-050 的需求合成来源与部署合成来源验证独立账户范围、覆盖与进度，并把结果贯通到真实生产入口的 Context/Perception 消费方：

| issue #66 验收点 | 实际交付与可复跑证据 |
| --- | --- |
| 需求 + 部署两个合成来源的采集、独立账户范围/覆盖/进度、读单元事务、回执、授权查询贯通消费方 | 新增强类型 `SourceUnitIdentity`（C08 ReadUnitKey 字段）、`req050DatabasePath` 受管入口、`runtime.req050()` 采集/回执/检查点/通知/授权管理、`openView(subject).query({capability:'requirements.situation.read', requirementId:'REQ-050'})`、`runtime.req050Perception(subject)`。见下文“公开入口”与“实际纵向路径”。 |
| 部署源第二页失败时需求源正常提交改期 | `source-isolation.test.mjs` 第 1 例（先提交需求源改期，再提交部署源第二页失败后的 partial）与第 8 例（部署源先失败并 partial，需求源随后仍提交完整改期）均 PASS。 |
| 只有获准独立正向组可记 partial | 部署分区批准组为 `deployment-run-fact`；未批准组 `deployment-other` 返回 `not-approved` 且零写入；仅派生聚合 `deployment-summary` 返回 `incomplete` 且零写入；混合页只提交批准组，聚合被隔离不落库；需求分区不支持 partial（`incomplete` 读单元返回 `incomplete`）。 |
| 部署父游标不得推进 | 第二页失败后的 partial：`parent_cursor` 保持 `dep-c0`、`coverage='partial'`、`lastSuccessfulReadAt=null`、`lastCompleteAt=null`，仅 `checkpoint_version` 由 0→1 作为部分观测的 CAS/元数据版本。`checkpoint_version` 不是父游标；第 3 例还验证已完整基线之后再次 partial 时 `parent_cursor` 保持 `dep-c1`、`lastCompleteAt` 不被刷新。 |
| 恢复后依回执续采，DEP-7 失败只记一次 | 恢复前先查 `receipt('dep-1')`：`outcome='partial'`、`committedCursor='dep-c0'`、原 token、`seq=2`；随后以新命令 `dep-2` 从仍为 `dep-c0` 的父游标续采，`DEP-7 running v6` 按稳定 occurrence 去重，`DEP-7 failed v7` 只插入一次事件/事实/通知；精确重放、异 digest/异 plan 冲突、重连 backfill 重读均不新增 DEP-7 失败事件。 |
| 重连补采不得补造实时通知 | backfill 模式观测到的历史失败（包括从未 live 见过的 DEP-9 failed）正常落为事实/事件（`delivery='backfill'`、`cause='backfill'`），但 `source_notification` 为空；之后 live 读取同一历史不补发；仅当新的 live 失败首次出现（DEP-10 failed）通知一次；重复 live 重放/后续 backfill 不重复通知。 |
| 交叉使用来源账户、旧代际结果、重复分页令牌不得污染另一分区 | 交叉账户、错误 scope/sourceInstanceId/cursorContractVersion、跨源页面、重复/外来/断链分页令牌、错误来源身份、单页冒充完整、陈旧游标、旧版本/同版本异状态冲突均被拒绝；每次拒绝前后用原始 SQLite 全表快照 deepEqual 证明两分区事实/回执/事件/通知/水位零变化，且之后两分区仍可独立使用。旧代际结果在撤权/重授后返回 `stale-generation`，不写入任何事实。 |
| 确认撤权立即阻断该源 | 撤销 A 的部署授权后，同一 store 与已打开 ViewClient 的部署采集、回执查询、通知查询、合并 Context 查询、Perception 立即 `unavailable`；需求分区检查点/回执/继续采集不受影响；重启后授权不复活（seed 只写一次）。对称地撤销需求授权只阻断需求源，部署仍可采集。重授后旧 generation 命令被拒。 |
| 缺页不得推断删除、完成或全覆盖 | 第二页失败仅有 page-1 正向事实可 partial；未观测到的 DEP-7 failed 保持未知，不推断成功或失败。已有完整基线后，新的 partial 页省略 DEP-7/DEP-8 也不删除其事实、不把 DEP-7 推断为成功、不刷新 `lastCompleteAt`，`coverage` 保守降为 `partial`；需求排期未观测时 `schedule.coverage` 仍为 `unknown`，不被部署数据“补齐”。 |
| Context/Perception 区分已知改期与部署情况未知 | 初始：`schedule coverage unknown, rescheduled=false`，`deployment outcome unknown`；需求源提交后：`plannedDate=2026-12-20`、`occurrences=[18→20]`、`schedule.coverage=complete`，而 `deployment.outcome='unknown'`、`coverage='unknown'`、`runs=[]`；部署源 partial 只为 `DEP-7 running v6` 时仍 `outcome='unknown'`、`known=false`、`coverage='partial'`；恢复完整后才 `outcome='failed'`、`known=true`、`coverage='complete'`。Context 与 Perception 对同一时刻结果一致且 Perception 只消费 Context 的已提交授权投影。 |
| 交付双源时序、分区水位、事实与回执差分及实际授权查询结果 | 见下文各表；测试直接读取临时 SQLite 原始表并逐行 deepEqual，同时通过生产入口查询检查点/回执/通知/Context/Perception。 |
| 真实生产入口到消费端组合验证、反例/变异并恢复 | 使用 `createManagedBackendRuntime({req050DatabasePath})` → `start` → `runtime.req050().apply*ReadUnit` → `openView(subject).query(requirements.situation.read)` / `runtime.req050Perception(subject)`；临时 SQLite 文件。实际执行 7 个生产源码变异并逐次恢复重建，全部产生预期 FAIL；最终源码/构建恢复后全套件 PASS。 |

## 设计对应（DD-05 / T02 / XCON-01/09）

| 原文要求 | 本次实现 |
| --- | --- |
| DD-05 §3：ReadUnitKey 含 package/instance/sourceInstanceId/stream/capability/scope/cursorContractVersion；账户绑定、generation、cursor 属执行 basis | `packages/contracts/src/sources.ts` 定义身份与命令/结果 DTO；`sourcePartitionKey(unit)` 仅从 8 个 C08 身份字段序列化分区键；账户、authorization generation、父游标、checkpoint version 独立存储并在写事务中校验。 |
| DD-05 §3：每页校验重复/循环令牌、来源身份、连续性、终止证据；页失败丢弃未提交数据 | `domains/adapter/read-unit.ts` 纯域校验：逐页白名单字段/schema、来源实例/scope/capability 精确匹配、页号/总页数连续、`pageToken` 唯一且来源命名空间匹配（需求 `req-` / 部署 `dep-`）、`nextPageToken` 链连续、末页 `nextPageToken=null` 且有 `terminalCursor`、聚合/运行项字段校验。重复令牌、断链、外来令牌、跨源页面、单页冒充完整均在进入事务前拒绝。 |
| DD-05 §4：普通分页仅已批准独立正向记录组可 partial；不推进父 cursor、不宣称 complete、不做缺失删除；派生/跨页依赖组整体隔离 | 部署分区的受信批准组为 `['deployment-run-fact']`；不完整读取只把 `deployment-run` 正向观测按 `groupKey` 分组交给 store 审批；`deployment-summary` 派生聚合永不作为 partial 候选；store 在写事务内重查批准组，无获批组 → `not-approved` 回滚。partial 不改 `parent_cursor`、`lastSuccessfulReadAt`、`lastCompleteAt`，不删除任何事实，仅记录 `coverage='partial'`、`lastObservedAt`、递增 checkpoint 元数据版本并落回执。 |
| DD-05 §5/C08：短事务、回执先于重试、幂等命令 + digest、未知结果先查 receipt、稳定 occurrence 去重 | `infrastructure/req050-store.ts`：单私有 SQLite 连接，WAL + FULL synchronous + FK + busy_timeout（与 #49 相同 open 纪律）；每个写入一个 `BEGIN IMMEDIATE` 事务，授权先于 payload 解释，事务内再次检查 grant/account/generation/receipt/cursor CAS/批准；`source_receipt(partition_key, command)` 保存 digest、plan_digest、outcome、token、seq、committed_cursor；完全相同命令返回原 token/outcome/cursor 且 `events=0, notifications=0`；同命令异 digest/异 plan → `conflict`；`source_event(partition_key, occurrence_key)` 唯一约束配合 `selectOccurrence` 去重；DEP-7 失败 occurrence 键为 `run:DEP-7:status:failed:v7`。 |
| DD-05 §4/§6：来源能力独立、同实体不同来源不互相覆盖、撤权立即 fence、不伪造实时通知 | 需求分区与部署分区为同一 SQLite 内两个独立行/表集合：独立账户 `acct-req-7`/`acct-dep-3`、独立 scope、独立 generator/epoch、独立父游标、独立覆盖与批准组、独立事件/回执。撤权删除该分区 grant、递增该分区 generation、重置父游标为 `baseline:gN` 并置覆盖 `unknown`；gate 与写事务均先检查 grant/account/generation，所以撤权后旧结果/旧回执重放立即被拒，重启 seed 不复活。通知仅在新插入的部署失败事件且受信 `mode='live'` 时写入 `source_notification`；`mode='backfill'` 永不写通知表。 |
| DD-04/DD-06：Context 只做授权投影、不写事实；Perception 只确定性派生、不读存储/模型/时钟 | `domains/context/situation.ts` 纯投影 `projectRequirementSituation(snapshot)`：从已授权提交快照计算 `deployment.outcome`（仅当已验证失败 run 存在才 `failed`，否则 `unknown`）、各 facet 覆盖/限制、合并 quality 与 `s1:` 内容版本，并深冻结结果；`domains/perception/index.ts` 新增 `deriveReq050Perception(contextResult)` 仅映射 Context 结果，显式保留 `deployment.known=false` 与 `outcome='unknown'`。 |
| 复用 #49 机制、不重做/不破坏 R-101 | 未修改 `r101-store.ts` 及其 schema/测试；新 store 复用同一受管运行时生命周期/单 owner 连接/WAL 检查/回执/代际/授权模式，使用独立 `req050DatabasePath` SQLite 文件，避免污染 M2 `fact/checkpoint/receipt` 行断言。既有 R-101、Delta、Snapshot、#61 Context 图测试全部保持通过。 |

### 公开入口与改动文件

真实入口仍为 `@worknerve/dsh-plugin/backend` 的 `createManagedBackendRuntime(options)`（内部 `createManagedWorkNerveRuntime`）：

- `createManagedBackendRuntime({ req050DatabasePath })`：仅当提供该路径时打开 REQ-050 合成源 store；关闭运行时一并关闭。未提供时既有行为完全不变。
- `runtime.req050()` 返回窄接口：
  - `applyRequirementReadUnit(command)` / `applyDeploymentReadUnit(command)`：受信采集入口。命令含 `unit`、`subject`、`account`、`generation`、`mode`、`command`、`digest`、`expectedCursor`、`readUnit`。
  - `checkpoint({ subject, source })`：当前授权检查点/账户/generation/父游标/覆盖/批准组/时间戳。
  - `receipt({ subject, source, commandId })`：当前授权回执查询。
  - `notifications({ subject, source })`：当前授权实时失败通知台账查询。
  - `revoke({ subject, source })` / `grant({ subject, source })`：合成权威授权管理；变更递增该分区 generation、重置基线并唤醒视图失效通知。
- `runtime.openView(subject).query({ capability: 'requirements.situation.read', requirementId: 'REQ-050' })`：真实 `ViewClient` 消费入口；也支持 `connectView` 既有绑定路径；拒绝分页/游标选择器（`invalid-request`），未知能力仍 `unsupported`，未知需求/未授权/撤权统一 `unavailable`。
- `runtime.req050Perception(subject)`：最小 Perception 消费入口；只调用 Context 纯投影后派生，不直接读存储。

改动文件（相对 base `4a283de`，共 14 文件，+3265/−8；本报告为第 15 个文件，不计入功能 diff）：

| 文件 | 变更 |
| --- | --- |
| `packages/contracts/src/sources.ts`（新） | REQ-050 合成双源共享类型：身份、页/项、校验命令、归一化计划、检查点/回执/通知/原始 Situation 快照与 `sourcePartitionKey`。 |
| `packages/contracts/src/view.ts` | 加法定义 `RequirementSituationResult` / `SituationLimitation`，`ViewQueryResult` 并入新能力结果；既有结果与能力不变。 |
| `packages/contracts/package.json` | 仅新增私有导出 `./sources`；无新依赖、无锁文件变更。 |
| `packages/worknerve/src/domains/adapter/read-unit-key.ts`（新） | 纯域 `resolveReadUnitKey`。 |
| `packages/worknerve/src/domains/adapter/read-unit.ts`（新） | 纯域需求/部署读单元校验与归一化计划（页令牌链、来源绑定、独立正向组/聚合隔离、计划摘要）。 |
| `packages/worknerve/src/domains/context/situation.ts`（新） | 纯 Context Situation 投影、限制/覆盖/`s1:`版本与深冻结。 |
| `packages/worknerve/src/domains/perception/index.ts` | 加法 `deriveReq050Perception`；既有 R101 派生不变。 |
| `packages/worknerve/src/infrastructure/req050-store.ts`（新） | REQ-050 双分区窄 SQLite 事务 owner：seed、gate、commit、回执重放、occurrence 去重、通知台账、授权查询、撤权/重授、Situation 已提交快照读取。 |
| `packages/worknerve/src/infrastructure/sqlite-foundation.ts` | 加法 `openReq050Store`，采用与 R-101/Delta 相同的连接与 PRAGMA 检查。 |
| `packages/worknerve/src/composition/index.ts` | `ManagedRuntimeOptions.req050DatabasePath`、受管 store 生命周期、`req050()`、`req050Perception`、`openView` 的 situation resolver（store 授权 + 可选 `ports.access` 仅可收窄）。 |
| `packages/worknerve/src/capabilities/index.ts` | `ViewClientOptions.situation` 注入与新能力分支；分页选择器仍拒绝。 |
| `packages/worknerve/src/capabilities/view-snapshot.ts` | 仅 3 行类型守卫：`deliveryRefs` 对共享 `status:'ok'+requirementId` 形状的新结果返回空引用；未改变 Snapshot 行为。 |
| `tests/fixtures/source-isolation.mjs`（新） | 公开合成 fixture：身份、账户、页/项构造器、失败页构造器、固定合成时刻。 |
| `tests/integration/source-isolation.test.mjs`（新） | 8 个从受管生产入口到消费端的集成用例，含原始 SQLite 快照差分。 |
| `docs/reports/WN-M3-SOURCE-ISOLATION.md`（本报告） | 交付与验证报告。 |

未改动：根配置、CI、锁文件、根/包依赖清单（仅 contracts 包 exports 新增 `./sources`）、`packages/worknerve/src/infrastructure/r101-store.ts`、`delta-store.ts`、R-101/Delta 既有测试、#10 冻结资产、治理脚本。

## 合成身份、分区与不变量

| 分区 | sourceInstanceId / stream / capability / scope / cursorContractVersion | 账户 | 初始 generation / 父游标 / 覆盖 | 批准独立正向组 |
| --- | --- | --- | --- | --- |
| requirements | `synthetic-requirements` / `requirements` / `requirements.read` / `workspace-a` / `req-pagination/v1` | `acct-req-7` | `1` / `req-c0` / `unknown`（初始事实 `REQ-050` 原计划=当前=`2026-12-18`，source_version 0） | `[]` |
| deployments | `synthetic-deployments` / `deployments` / `deployment.read` / `environment-prod` / `deployment-pages/v1` | `acct-dep-3` | `1` / `dep-c0` / `unknown`（无运行事实） | `['deployment-run-fact']` |

两个分区公用 `packageId='worknerve.req050.synthetic'`、`packageVersion='1.0.0'`、`instanceId='instance-a'`；初始仅主体 `A` 同时获准两个分区。未授权/不存在/撤权在读取接口统一返回 `unavailable`，不泄露存在性（XCON-09）。

关键不变量：

- `source_partition.parent_cursor` 是父集合水位；`baseline_cursor` 用于撤权/重授后的新基线（`dep-c0:g3` 等）。`checkpoint_version` 是乐观版本/部分观测元数据，partial 可递增但不改父游标。完整提交才同时更新 `parent_cursor=terminalCursor`、`coverage='complete'`、`lastSuccessfulReadAt`、`lastCompleteAt`、`lastObservedAt`。
- `source_event(partition_key, occurrence_key)` 唯一：需求改期为 `reschedule:<prior>-><next>:v<revision>`；部署状态为 `run:<runId>:status:<status>:v<sourceVersion>`。同一 run 的首次观测或状态改变产生事件，相同版本同状态重复读取跳过，较旧版本回滚 `stale-version`，同版本异状态回滚 `conflict`。
- `source_notification` 只在新插入部署事件 `next_state='failed'` 且命令 `mode='live'` 时插入；同一事件 seq 作为主键/外键；`mode='backfill'` 永不插入。通知台账只表达合成失败告警，不是通用宿主推送或业务提醒。
- `source_receipt(partition_key, command)` 保存命令 digest 与规范化 `plan_digest`；重放先校验授权/generation/账户，再返回原 token/outcome/committedCursor 且 `events=0,notifications=0`；同命令不同 digest 或不同 plan → `conflict`。
- 授权先于 payload 解释：`runtime.req050()` 先经 store `gate` 检查分区/当前 grant/账户/gen（被撤权/旧 generation 不解析读单元，直接返回 `unavailable`/`account-mismatch`/`stale-generation`），校验后写事务内再次完整重查；因此撤权、旧代际与越权账户不会得到 payload 有效性侧信道，也不会写入。

## 实际纵向路径

测试只消费构建产物 `@worknerve/dsh-plugin/backend`（`packages/*/dist`），流程为：

1. `createManagedBackendRuntime({ req050DatabasePath: <临时目录>/req050.sqlite })` → `await runtime.start()`。
2. `runtime.req050().applyRequirementReadUnit` / `applyDeploymentReadUnit`：可信调用方把合成来源页/失败结果传入 → Adapter 纯域 `resolveReadUnitKey` + `gate` → `validateRequirementReadUnit` / `validateDeploymentReadUnit` 归一化计划 → store 短事务重查授权/generation/账户/回执/CAS/批准 → 原子写事实/事件/回执/水位（及 live 失败通知）→ 提交后 `notifyViewChange()`。
3. `runtime.openView('A').query({capability:'requirements.situation.read', requirementId:'REQ-050'})`：真实 `createViewClient` 分支 → 受管 composition 绑定的 `situationResolver` → store `readSituationSnapshot` 同一读事务检查两分区 grant 并读已提交 requirement/deployment 表 → `projectRequirementSituation` 纯投影/深冻结 → ViewClient 返回。
4. `runtime.req050Perception('A')`：store 读取授权已提交快照 → Context 纯投影 → `deriveReq050Perception` 确定性派生 → 返回。Perception 不读数据库/模型/时钟。
5. `runtime.req050().checkpoint/receipt/notifications/revoke/grant`：同一受管 store 的授权查询与管理窄接口。
6. 测试用第二连接 `DatabaseSync(path)` 读取原始 SQLite（`source_partition/source_grant/requirement_fact/deployment_run_fact/source_event/source_receipt/source_notification`）做事实/回执/事件/通知/水位差分；不是只测孤立 codec。

## 双源时序、分区水位、事实与回执差分

以下为 `source-isolation.test.mjs` 第 1 例实际断言值（固定合成日期 2026-12-15，合成观测时间见 fixture；时间为 Asia/Singapore 偏移字面值，不是真实平台时间）：

| 步骤 | 动作/源结果 | 需求分区 | 部署分区 | 事件/通知增量 |
| --- | --- | --- | --- | --- |
| t0 初始 | 无采集 | gen1 cursor `req-c0` coverage `unknown` version0 last*=null | gen1 cursor `dep-c0` coverage `unknown` version0 last*=null | 0 / 0 |
| t1 需求改期 | `req-1` live 完整两页：`REQ-050` 12-18→12-20，revision 8，页令牌 `req-t1→req-t2`，terminal `req-c1` | `ok complete replayed=false cursor=req-c1 coverage=complete events=1`；version1 lastSuccessful=lastComplete=lastObserved=`2026-12-15T10:00:00+08:00` | 不变 | 需求 `reschedule:2026-12-18->2026-12-20:v8` 1 条；通知 0 |
| t2 部署第二页失败 | `dep-1` live `status=incomplete` 仅 page-1 有效；页项 `DEP-7 running v6`（group `deployment-run-fact`）；failedPage=2 | 不变（req-c1/complete/version1） | `ok partial cursor=dep-c0 coverage=partial events=1 notifications=0`；version1 lastObserved=`10:00:00`，lastSuccessful/lastComplete 仍 null | 部署 `run:DEP-7:status:running:v6` 1 条；通知 0 |
| t3 依回执恢复 | 先 `receipt(dep-1)` → `partial/committedCursor=dep-c0/token 原值/seq=2`；再 `dep-2` live 完整两页（t=10:10）从 `expectedCursor=dep-c0` 续采，terminal `dep-c1` | 不变 | `ok complete cursor=dep-c1 coverage=complete events=2 notifications=1`；version2 lastSuccessful=lastComplete=lastObserved=`2026-12-15T10:10:01+08:00` | 新增 `run:DEP-7:status:failed:v7`（prior running→failed，仅 1 次）+ `run:DEP-8:status:succeeded:v2`；running v6 重读去重；通知 1 条仅 DEP-7 |
| t4 精确重放/冲突 | 重放 `req-1`/`dep-1`/`dep-2`；同命令异 digest；同命令同 digest 异 plan | 不变 | 不变 | 重放全部 `replayed=true, events=0, notifications=0`；冲突 `conflict` 零写入 |

事实差分（原始 SQLite 行）：

| 阶段 | `requirement_fact`（requirement_id, original, planned_date, source_version, observed_at, updated_seq） | `deployment_run_fact`（run_id, status, source_version, observed_at, updated_seq） |
| --- | --- | --- |
| t0 | `REQ-050, 2026-12-18, 2026-12-18, 0, null, null` | 空 |
| t2 | `REQ-050, 2026-12-18, 2026-12-20, 8, 2026-12-15T10:00:00+08:00, 1` | `DEP-7, running, 6, 2026-12-15T09:55:00+08:00, 2` |
| t3 | 同上 | `DEP-7, failed, 7, 2026-12-15T10:00:00+08:00, 3`；`DEP-8, succeeded, 2, 2026-12-15T09:58:00+08:00, 4` |

回执差分（`source_receipt`：command, digest, outcome, committed_cursor, seq）：

| 阶段 | 回执 |
| --- | --- |
| t0 | 空 |
| t1 | `req-1, req-d1, complete, req-c1, 1` |
| t2 | 增加 `dep-1, dep-d1, partial, dep-c0, 2`（token 为 partial 返回 token，`committedCursor` 指向未推进的父游标） |
| t3 | 增加 `dep-2, dep-d2, complete, dep-c1, 4`；t4 重放返回对应原 token，不新增行 |

事件与通知最终台账（t3/t4 后；seq 为全库事件序号）：

| seq | partition / occurrence_key | entity | prior→next | observedAt | delivery/cause | 通知 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | requirements / `reschedule:2026-12-18->2026-12-20:v8` | REQ-050 | 2026-12-18→2026-12-20 | `2026-12-15T10:00:00+08:00` | live/business | 无 |
| 2 | deployments / `run:DEP-7:status:running:v6` | DEP-7 | null→running | `2026-12-15T09:55:00+08:00` | live/business | 无 |
| 3 | deployments / `run:DEP-7:status:failed:v7` | DEP-7 | running→failed | `2026-12-15T10:00:00+08:00` | live/business | `source_notification(seq=3, DEP-7, failed)` 唯一 |
| 4 | deployments / `run:DEP-8:status:succeeded:v2` | DEP-8 | null→succeeded | `2026-12-15T09:58:00+08:00` | live/business | 无 |

`DEP-7` 且 `next_state='failed'` 的事件计数=1；DEP-7 失败通知计数=1；最终父游标需求 `req-c1`、部署 `dep-c1`，覆盖均 `complete`，checkpoint_version 需求 1、部署 2。

### 消费端 Context / Perception 实际结果

`openView('A').query(requirements.situation.read)` 的语义（省略 `s1:` 版本，测试另断言格式 `^s1:[0-9a-f]{16}$`、确定性、状态变化版本改变与深冻结）：

| 时刻 | schedule（Context） | deployment（Context） | quality |
| --- | --- | --- | --- |
| t0 | original/planned=`2026-12-18`，rescheduled=false，occurrences=[]，coverage=`unknown` | outcome=`unknown`, coverage=`unknown`, limitations=`['source-unknown']`, runs=[] | coverage `unknown`, limitations `['source-unknown']` |
| t1 需求提交后 | planned=`2026-12-20`，rescheduled=true，occurrences=`[{prior:'2026-12-18', next:'2026-12-20'}]`，coverage=`complete` | outcome=`unknown`, coverage=`unknown`, limitations=`['source-unknown']`, runs=[] | coverage `partial`, limitations `['source-unknown']` |
| t2 部署 partial 后 | 同上（complete） | outcome=`unknown`, coverage=`partial`, limitations=`['source-partial']`, runs=`[DEP-7 running v6 @09:55]` | coverage `partial`, limitations `['source-partial']` |
| t3 恢复完整后 | 同上（complete） | outcome=`failed`, coverage=`complete`, limitations=`[]`, runs=`[DEP-7 failed v7 @10:00, DEP-8 succeeded v2 @09:58]`（按 runId 稳定排序） | coverage `complete`, limitations `[]` |

Perception `runtime.req050Perception('A')` 在上述各时刻与 Context 语义一致：`rescheduled` 分别为 false/true/true/true；`deployment.known` 分别为 false/false/false/true；`deployment.outcome` 分别为 unknown/unknown/unknown/failed；`runs/limitations/coverage/quality` 同 Context。即：

- 已知改期：`plannedDate=2026-12-20`、`occurrences` 有真实前后证据、`rescheduled=true`、`scheduleCoverage=complete`。
- 部署情况未知：`outcome='unknown'`、`known=false`；partial 仅给出已验证的 `DEP-7 running v6` 正向事实，不把它解释为“未失败/成功/完成”；缺失页面不产生任何负向结论。
- 恢复后 `outcome='failed'` 只由已验证的 `DEP-7 failed v7` 事实支持，不推断其他 run 成功或需求完成。

### 重连 backfill 与通知反例（第 2 例）

- `dep-backfill-1`（`mode='backfill'`）从 `dep-c0` 完整读取含历史 `DEP-7 failed v7`、`DEP-8 succeeded v2` 及从未 live 见过的 `DEP-9 failed v1`：提交 4 条事件（running/failed/succeeded/failed）全部 `delivery='backfill', cause='backfill'`，`notifications=0`，`source_notification` 空；事实含 DEP-9 failed；Context `outcome='failed', coverage='complete'`。
- 随后 live 读取同一历史到 `dep-c2`：`events=0, notifications=0`，不追溯把旧历史当实时通知。
- live 读取出现真正新的 `DEP-10 failed v1`（到 `dep-c3`）：`events=1, notifications=1`，通知台账仅 `seq=5, occurrenceKey='run:DEP-10:status:failed:v1', runId='DEP-10'`；精确重放 `events=0, notifications=0`。
- 之后 backfill 出现新的 `DEP-11 failed v1`（到 `dep-c4`）：事实/事件 1 条 `delivery='backfill'`，`notifications=0`，台账仍仅 DEP-10 一条。`DEP-7 failed` 事件始终仅 1 条。

### 缺页不推断删除/完成/全覆盖（第 3 例第二段）

先 live 完整基线 `dep-base` 建立 `DEP-7 failed v7`、`DEP-8 succeeded v2`、父游标 `dep-c1`、`lastCompleteAt=2026-12-15T10:00:01+08:00`。随后 `dep-next-partial`（`mode=live`, `expectedCursor=dep-c1`, 仅 page-1 有效，页 1 只给新 `DEP-9 running v3`，完全省略 DEP-7/DEP-8）提交 partial：

- 父游标保持 `dep-c1`，`lastCompleteAt` 保持 `10:00:01`，`lastObservedAt=10:20:00`，`checkpoint_version=2`，`coverage='partial'`。
- `deployment_run_fact` 三条并存：`DEP-7 failed v7`（updated_seq 2）、`DEP-8 succeeded v2`（3）、`DEP-9 running v3`（4）；没有删除/tombstone/完成事件。
- Context：`deployment.outcome='failed'`（已验证的 DEP-7 失败仍已知）、`coverage='partial'`、`limitations=['source-partial']`、runs 三条；`quality.coverage='partial'`、`quality.limitations=['source-unknown','source-partial']`（需求从未观测仍贡献 source-unknown）。
- 需求 `schedule.coverage='unknown'`、计划仍 `2026-12-18`、`rescheduled=false`，不被部署数据当成需求完成或排期更新。

### 实际授权查询结果（第 1、4、5、6 例）

| 主体 / 状态 | checkpoint req | checkpoint dep | 回执/通知 | Context Situation | Perception |
| --- | --- | --- | --- | --- | --- |
| A 初始 | gen1 `acct-req-7` cursor `req-c0` coverage unknown approvedGroups [] | gen1 `acct-dep-3` cursor `dep-c0` coverage unknown approvedGroups `['deployment-run-fact']` | 空/空 | 见 t0 | 见 t0 |
| B（未授权） | unavailable | unavailable | unavailable | unavailable（`openView('B')`） | unavailable |
| A 需求提交后 | gen1 `req-c1` complete version1 last* T0 | 同初始 | req 回执 token 匹配、seq1 | 见 t1 | 见 t1 |
| A partial 后 | 同上 | gen1 `dep-c0` partial version1 lastObserved T0，lastSuccessful/lastComplete null | dep-1 partial 回执 `committedCursor=dep-c0` seq2 token 匹配；通知空 | 见 t2 | 见 t2 |
| A 恢复后 | 同上 | gen1 `dep-c1` complete version2 last*=T_RECOVERY_PAGE2 | dep-2 complete 回执 `dep-c1` seq4 token 匹配；通知唯一 DEP-7 | 见 t3 | 见 t3 |
| A 撤销部署源 | 仍 ok（cursor `req-c1`，回执 req-1 仍可查） | unavailable（checkpoint/receipt/notifications/采集/replay 全部） | 部署回执/通知 unavailable | unavailable | unavailable |
| 重启后（部署仍撤权） | 仍 ok（后续需求采集推进到 `req-c2`） | unavailable（seed 不恢复 grant） | — | unavailable | unavailable |
| A 重授部署源 | gen3 cursor `dep-c0:g3` coverage unknown lastCompleteAt null approvedGroups 同前；旧 gen1 结果（含旧回执重放）→ `stale-generation` 零写入；新 gen3 baseline 成功 cursor `dep-c1` complete | 同上 | 见报告后文 | 重授并续采后：schedule planned=`2026-12-20`, occurrences=`[18→20]`, coverage complete；deployment outcome failed, coverage complete, runs DEP-7/DEP-8 | 可用且 `known=true` |
| A 撤销需求源（第 6 例） | unavailable | 仍 ok：gen1 cursor `dep-c1`→继续采集到 `dep-c2`，新 DEP-9 失败 live 通知 seq5 一条 | 需求回执 unavailable；部署照常 | unavailable（合并能力两分区缺一即 fail closed） | unavailable |
| A 重授需求源 | gen3 cursor `req-c0:g3` unknown；旧 gen1/gen3-旧游标分别 `stale-generation`/`stale-cursor`；gen3 新基线成功后 cursor `req-c1` complete，历史 occurrence 保留 | gen1 不受影响 | 部署通知仍仅 DEP-9 | 最终两源可用，schedule planned `2026-12-20`, occurrences `[18→20]` complete；deployment failed complete runs DEP-7/DEP-8/DEP-9 | 一致 |

## 关键反例与独立预期（全部在自动化测试中）

- **未批准/派生组**：部署 partial 携带 `deployment-other` 组 → `not-approved`；仅 `deployment-summary` 聚合 → `incomplete`；批准 `DEP-7 running` + 派生聚合混合页 → 只提交批准运行事实 1 条/回执 1 条，聚合无表/无事件/无回执；需求源 incomplete 读单元 → `incomplete` 零写入。
- **跨源单元/页面**：部署命令带需求 `unit` → `unavailable`（角色/键不匹配）；需求命令带部署 `unit` → `unavailable`；需求命令带来源账户 `acct-dep-3`、部署命令带 `acct-req-7`、完整/不完整两种均 `account-mismatch`；需求页喂给部署或反之 → `invalid`；需求 scope 改 `environment-staging`、需求 sourceInstanceId 改 `other-requirements`、cursorContractVersion 改 `req-pagination/v2` → `unavailable`；部署页 scope 被改 → `invalid`。
- **重复/外来/断链分页令牌**：需求重复 `req-t1/req-t1`、外来 `dep-t1/dep-t2`、断链 page1.next=`req-t2` 而 page2.token=`req-t3` → `invalid`；部署重复 `dep-t1/dep-t1`、外来 token `req-t1/dep-t2` → `invalid`；仅给第 1 页却声称 `status='ok'` → `incomplete`。
- **陈旧/冲突**：错误 `expectedCursor` → `stale-cursor`；需求旧 revision 7（已存 8）→ `stale-version`；同 revision 8 不同日期 `2026-12-22` → `conflict`；部署完整单元先含新 `DEP-9 failed v1` 再含 `DEP-7 succeeded v7`（同版本异状态）→ `conflict` 整体回滚，`DEP-9` 不落库；先 `DEP-9` 再 `DEP-7 failed v6`（旧版本）→ `stale-version` 整体回滚；拒绝前后原始快照逐行相等。
- **撤权/旧代际**：撤权后立即 `unavailable`（包括旧回执重放查询在 grant 检查处即被拒，不能重发现旧结果）；重启后仍 `unavailable`；重授后旧 gen1 命令（含同一旧回执重放）→ `stale-generation`；gen3 但旧游标 `dep-c0` → `stale-cursor`；旧代际尝试携带新 `DEP-OLD` 失败事实 → 零写入，最终事实无 `DEP-OLD`。需求源对称验证。
- **外部锁/存储失败**：测试持有外部连接 `BEGIN IMMEDIATE` 时调用部署完整提交 → `ERR_SQLITE_ERROR` errcode 5 `SQLITE_BUSY`，外部事务仍活动；释放前原始表快照与 t0 完整相同（无半提交、无烧号、无回执）；释放后先提交需求源成功（seq1），再重试同一部署命令成功（`outcome=complete cursor=dep-c1 events=3 notifications=0` backfill，回执/事件/FK 正常）。
- **反向顺序**：部署源先第二页失败并 partial（DEP-7 running，父游标 `dep-c0`、partial），需求源随后仍提交完整改期（`req-c1`、事件 1、回执 1）；原始事件顺序为部署 running seq1、需求 reschedule seq2；Context/Perception 显示已知改期与部署未知。
- **只读/无权限**：B 的 Context/Perception/checkpoint/receipt/notifications 全部 `unavailable`，与未知需求 `REQ-999` 同一结果；`requirements.situation.read` 带 `continuation` → `invalid-request`，未知能力 `requirements.none` → `unsupported`；成功结果深冻结，篡改抛 `TypeError`。

## 实际验证命令、环境与结果

环境：Windows 11（worktree 路径 `D:\itemPerson\dsh-worknerve-wt\m3-source-isolation`）；Node `v26.15.0`；SQLite 通过内置 `node:sqlite`；使用 worktree 内离线依赖直接入口（未运行 `pnpm` shim 包装，CI/PR 门禁待整合入口）。以下为最终恢复后源码/构建实跑结果（2026-12-15 SGT）：

| 命令 | 结果 |
| --- | --- |
| `node ./node_modules/typescript-native/bin/tsc -p tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | PASS，exit 0 |
| `node node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | PASS，4 projects（contracts/presentation/core/dsh-plugin） |
| `node --test tests/integration/source-isolation.test.mjs` | PASS，8/8（本报告全部场景；约 2.3s） |
| `node --test tests/integration/*.test.mjs` | PASS，348/348（原 340 例全部保持 + 新 8 例；约 27s） |
| `node scripts/check-architecture.mjs` | PASS，exit 0；source graph 38 modules / 92 edges，含新 `contracts/sources`、core 129 inputs、backend 130 inputs、client 2 inputs |
| `node --test tests/architecture/*.test.mjs` | PASS，36/36 |
| `node_modules/.bin/vitest.cmd run tests/foundation` | PASS，2 files / 18 tests |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | PASS，8/8 |
| `node --test scripts/tests/*.test.mjs` | PASS，49/49 |
| `node tests/harness/main.mjs` | PASS：`A: R-101 Release preparation · 2026-12-18`；`B: R-102 Intake review · 2026-12-21` |
| `git diff --check`；`git status --short` | PASS，无空白错误；提交后工作区干净 |

未运行（NOT RUN）：真实企业/平台/凭据/网络外发、真实 HTTP 采集器、真实外部 executor/SDK 兼容、浏览器 Playwright 实跑、真实 DSH 宿主探针、`--handover` 正式退出（仍为 M1 历史固定候选结论，本项未改治理机制）、PR CI/推送/合并、独立复核（由 lead 安排）。这些不记为通过，也不构成阶段/产品验收依据。

## 关键断言变异测试（临时修改生产源码，经重建后实跑，最终已恢复）

每次仅改一个生产源字符串，`nx run-many -t build --exclude dsh-worknerve --skip-nx-cache` 重建后运行 `node --test tests/integration/source-isolation.test.mjs`（当时含 7 例），随后 `git checkout -- <file>` 恢复并重建；最终 `git status --short` 为空，全套 8 例与全集成 348 例恢复 PASS：

| 变异 | 实跑结果（FAIL 证据） | 恢复 |
| --- | --- | --- |
| M1 `updatePartitionPartial` 改为推进父游标到 `dep-c1` 且 `coverage='complete'` | FAIL 2/7：第 1 例 checkpoint 实际 `cursor='dep-c1', coverage='complete'` 期望 `dep-c0/partial`；第 3 例分区行实际 `dep-c1/complete` 期望 `dep-c0/partial` | 恢复重建 |
| M2 部署 occurrence 键追加本次 commit token（破坏稳定身份） | FAIL 5/7：第 1 例事件键带 UUID 期望稳定键；第 2 例 backfill 事件键带 token；后续去重/回执相关断言失败 | 恢复重建 |
| M3 去掉通知插入的 `input.mode === 'live'` 条件 | FAIL 4/7：第 2 例 backfill 后通知实际 2 期望 0；第 5/6/7 例的 backfill 基线/重试路径通知实际非空期望空（含 DEP-7 被误报） | 恢复重建 |
| M4 `revoke` 不删除 grant（`removed.changes=0`） | FAIL 2/7：第 5 例撤销部署后 checkpoint 实际 `ok cursor=dep-c1` 期望 `unavailable`；第 6 例需求同 | 恢复重建 |
| M5 partial 审批改为 `eligible = plan.groups`（绕过批准组过滤） | FAIL 1/7：第 3 例未批准组实际 `{status:'ok', outcome:'partial', events:1, notifications:1}` 期望 `{status:'not-approved'}` | 恢复重建 |
| M6 Context 投影把无失败 run 时的 `deployment.outcome` 强行改为 `'failed'` | FAIL 1/7：第 1 例初始实际 `deployment.outcome='failed'` 期望 `'unknown'` | 恢复重建 |
| M7 移除两处纯域校验 `if (tokens.has(page.pageToken)) return invalid()` | FAIL 1/7：第 4 例重复需求令牌实际 `stale-cursor` 期望 `invalid`（校验不再拦重复令牌） | 恢复重建 |

## 未测项、残余限制与已知缺口

- **仅合成纵向切片**：REQ-050 / DEP-7 / DEP-8 等、固定合成时间/计划日期/测试门槛均公开合成数据；未接真实需求平台、Jenkins/GitHub 或任何企业系统，未做真实网络/HTTP、真实凭据、真实 ACL 存储、真实外部 executor 或 SDK 包，不构成真实接入/生产验收。
- **新能力范围**：`requirements.situation.read` 与 `req050Perception` 仅对配置 `req050DatabasePath` 的受管运行时可用；未接入旧 `requirements.read` 返回形状（保持兼容），未扩展 #61/#62/#65 的 Context 图/Snapshot/Delta observation 到新 Situation DTO（`observe(requirements.situation.read)` 不支持，仍走既有能力）；未做 UI/presentation 展示、分页、订阅推送或跨视图已读。Situation 每次从 store 已提交授权快照读取，未新增缓存。
- **授权模型边界**：合成分区只建模单一授权主体 `A`（初始各分区 gen1）；`revoke/grant` 是受信管理入口，按分区旋转 generation 并把该分区父游标重置到新 baseline，可能同时影响同分区其他主体（若未来用管理员 grant 给其他 subject，会重置该分区所有主体的进度）；未实现多主体矩阵/角色层级/真实外部授权源。撤权后的历史事实/事件保留（仅 grant 删除、覆盖重置、无法读取）；重授后新 baseline 前若读取，旧事实可能以 `coverage='unknown'` 呈现，这是“保留历史事实但明确当前未完整验证”的选择，不是旧授权下的可读性。合并 Situation/Perception 要求两分区当前均获准，缺一即整体 `unavailable`；单源读取仍按各自 grant 独立可用。
- **通知语义**：`source_notification` 只是合成失败告警台账，不是真实推送传输；live/backfill 分类由受信调用方传入命令 `mode`，store 只能保证该契约下 backfill 不插入、live 新失败一次，防不了拥有可信写入口的恶意调用方把历史伪装为 live（与 #49 受信调用方提供已读页处于同一信任边界）。未建模 at-least-once 推送重试、接收方回执或撤销已发送通知。
- **partial 覆盖降级选择**：已 `complete` 的部署分区在后续不完整读取命中获批正向组后，本实现把当前 `coverage` 降为 `partial`（保留先前 `lastCompleteAt` 与全部已验证事实），以保守表达“最近一次读取未完整证实”。这不代表先前完整水位被推进或覆盖丢失；若未来设计希望保留 complete 覆盖同时单独记录最近观察质量，需要独立评审确认。
- **checkpoint_version 语义**：partial 递增 `checkpoint_version`（部分观测/回执元数据 CAS 版本），`parent_cursor`、`lastSuccessfulReadAt`、`lastCompleteAt` 不变；报告与测试已区分两者，但外部若把 `checkpoint_version` 当父水位会误读，后续消费接口应只读 `cursor/coverage/lastCompleteAt` 判断。
- **分页/读单元边界**：分页校验假设受信调用方已在内存中拿到有限页数组；未做传输层流式限页/内存/超时/预算强制，也未定义全局最大页数常量（合成源仅固定 2 页）。`sourceVersion` 要求正整数；需求页 revision 只允许同源单调/同版同值，无真实平台复杂语义。
- **故障/持久性**：已测外部 `SQLITE_BUSY` 回滚重试、冲突整体回滚、关闭重开与授权持久化；未做真实掉电/进程崩溃/WAL 损坏/磁盘满容量注入（新 store 未跑类似 #49 `PRAGMA max_page_count` 的容量测试，虽然共享同一 owner 纪律）；未测并发多连接写竞争/长读/大负载/内存与时延 SLA。所有时间戳为 fixture 固定文本，未接真实时钟/调度。
- **工程与治理**：未更新权威架构/契约正文（仅在 `packages/contracts` 与报告新增加法类型/实现），未修改根配置、CI、锁文件或依赖；新 `./sources` 导出由 `pnpm` 打包/CI 仍需整合入口复核。未做独立上下文复核；本报告不声称独立 PASS 或任何阶段验收。

## 独立复核与下一步建议

- 候选状态：**候选可审（review-ready 候选，非自签 PASS）**。请 lead 按常设授权推送分支/创建 PR 并安排独立复核；独立复核者应基于 base `4a283de` 与功能/测试 head `5833c2f`（或包含本报告的最终 head）独立构造探针，重点复核：partial 与父游标/`checkpoint_version` 的区分、未批准/派生组隔离、DEP-7 失败 occurrence 去重、backfill 不补发实时通知、撤权/重授权旧 generation/cursor、跨源账户/令牌/页面注入与原始表零变化、Context/Perception 对 unknown 与 failed 的区分。
- 若复核要求返工，仍在本任务/本分支继续整改（不改变范围/授权）；合流/推送/PR 由 lead 执行，本实施者不操作 GitHub 写接口、不自行领取下一项。
