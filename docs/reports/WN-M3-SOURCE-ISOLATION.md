# WorkNerve #66 · M3 双源采集的部分失败隔离与恢复 · 实施与自测报告（第一轮复核整改候选）

## 任务、授权、基准与候选状态

- 任务：`WN-M3-SOURCE-ISOLATION` / [#66](https://github.com/LordVenatagon/dsh-worknerve/issues/66)；父目标 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。协调者 root `lead` 登记 intake 为 issue #66 comment 7725116683；attempt `m3-source-isolation-01`。
- 执行身份：单一实施写入者 `source-isolation-implementer`（本轮整改不 spawn 子 Agent、不调用 GitHub 写接口、不 push/改 PR/合并、不改 main 或其他工作树）。
- 工作区：隔离 git worktree `D:\itemPerson\dsh-worknerve-wt\m3-source-isolation`；分支 `codex/m3-source-isolation`；Draft PR [#92](https://github.com/LordVenatagon/dsh-worknerve/pull/92)。
- 实际 base：`4a283de9fe28d8fe4893d7dd88323ca6ab015139`（main，Merge PR #91）。
- 第一轮候选历史：[#66 第一轮独立复核](https://github.com/LordVenatagon/dsh-worknerve/issues/66) 绑定 base `4a283de…` / head `b9ffc8bb91d59669e4c5990626c97ed7fdd4307d`，结论 **NEEDS_REVISION**：阻断项 F1，另有 F2–F5；本报告与分支提交为其整改（未 push，由 lead 更新评审工作区后另行独立复核）。
- 本地分步提交（均基于 base，无 rebase/reset/强推）：
  - `884df3a` `feat(m3): isolate synthetic REQ-050 requirement and deployment sources (#66)`：首版生产实现与共享类型。
  - `9c9df9a` `test(m3): cover dual-source partial recovery, isolation and revocation (#66)`：首版 fixture 与集成测试。
  - `5833c2f` `test(m3): verify deployment failure first still allows requirement reschedule (#66)`。
  - `b9ffc8b` `docs(m3): report REQ-050 dual-source isolation implementation and verification (#66)`：首版报告（已被本报告替代）。
  - `512b088` `fix(m3): keep ordinary deployment pagination partial and bind receipt basis (#66 F1-F5)`：F1–F5 生产整改。
  - `23ce421` `test(m3): cover F1-F5 review remediation regressions (#66)`：更正旧断言并新增 F1/F3/F4/F5 回归（测试现 11 例）。
  - 本报告为后续文档提交；功能/测试 head 为 `23ce42182f6265b3e8ebbcb30b0164498f8bdd98`，候选最终 HEAD 为该报告文档提交，完整 SHA 在最终回报给出。
- 范围：仅公开合成数据 REQ-050 / DEP-7 / DEP-8，不接真实企业平台、不使用真实凭据、不加载外部 executor、不另建 SDK、不涉及 #10 封存域、不发布/部署。**本报告只交付实施与自测证据；F1–F5 为实施者自测关闭，待独立复核确认；不签发独立 PASS、阶段验收或产品验收。**
- 执行窗口：第一轮整改在 2026-12-15 Asia/Singapore 14:22–14:3x 内完成，处于 02:00–20:00 允许窗口。

## 第一轮独立复核 F1–F5 与逐项整改

| 编号/级别 | 独立复核发现 | 本轮整改（生产实现） | 更正/新增回归与实跑证据 |
| --- | --- | --- | --- |
| **F1 blocker/high** | 部署源是 ordinary pagination without consistency token；首版在 `status=ok` 两页齐全时生成 `deployment-complete`，推进父游标 `dep-c1`、宣称 complete、刷新 `lastSuccessfulReadAt/lastCompleteAt`、绕过批准组过滤；Context/Perception/quality 可出现 complete。独立依据 ED-05:114/276/293、RT-04、DD-05 §4：普通分页只能提交已批准独立正向组为 partial，父 cursor 不变，不宣称 complete；无一致性/segment cursor 契约不得以末页 `terminalCursor` 自称完整。 | 1) `contracts/sources.ts` 删除 `DeploymentCommitPlan` 的 complete 分支，只保留 `deployment-partial`（groups/observedAt/planDigest），明确无 complete 计划。<br>2) `domains/adapter/read-unit.ts`：删除 `deployment-complete` 生成；`status=ok` 且页齐与 `status=incomplete` 均只按 `groupKey` 提取正向 run 观测组，派生聚合隔离；末页 `terminalCursor` 仅作终端证据校验，**绝不进入计划/水位**。<br>3) `req050-store.ts commitDeployment`：只接受 `deployment-partial`；事务内始终按分区批准组过滤（`deployment-run-fact`），无获批组 `not-approved` 回滚；所有成功提交只走 `updatePartitionPartial`（`coverage='partial'`、检查点元数据版本+1、`lastObservedAt` 更新），**从不更新 `parent_cursor`、`lastSuccessfulReadAt`、`lastCompleteAt`**；回执恒 `outcome='partial', coverage='partial', committed_cursor=当前父游标`（初始 `dep-c0`/重授后 `dep-c0:gN`）。<br>4) `domains/context/situation.ts` + `contracts/view.ts`：`deployment.coverage` 与 `quality.coverage` 类型收窄为 `'partial' │ 'unknown'`；快照若声称 deployment `complete` 也 fail closed 映射为 `unknown`；overall quality 永不 complete；仅已验证 failed run 事实支持 `outcome='failed'`/`known=true`。 | 更正第 1/2/3/4/5/6/7/8 例旧期望（partial 恢复仍是 partial/dep-c0；Context/Perception final `coverage='partial', limitations=['source-partial']`）。新增第 9 例：① status=ok 两页仅 `deployment-other` 未批准组 → `not-approved` 原始快照零变化；② status=ok 两页混合批准 `DEP-7 running v6/failed v7`、`DEP-8 succeeded v2` 与未批准 `DEP-UNAPPROVED failed v1` → 只提交批准组：`outcome=partial, cursor=dep-c0, coverage=partial, events=3, notifications=1`；`deployment_run_fact` 仅 DEP-7 failed v7/DEP-8 succeeded v2，`source_event` 无 `DEP-UNAPPROVED`；原始分区 `parent_cursor='dep-c0', coverage='partial', last_successful_read_at=NULL, last_complete_at=NULL, last_observed_at=10:00:01, checkpoint_version=1`；receipt 原始行 `dep-ok-mixed/partial/partial/gen1/req050:deployments:g1/dep-c0/seq3`；Context `outcome=failed, coverage=partial, limitations=['source-partial'], quality=partial`；Perception `known=true, outcome=failed, coverage=partial, quality=partial`（均不得 complete）；③ 再次 status=ok 全重复读取仍 `outcome=partial, cursor=dep-c0, coverage=partial, events=0, notifications=0`，父游标不变、通知不重复。 |
| **F2 medium** | receipt 幂等重放未绑定 generation/access epoch；撤权重授后以当前 generation 重试旧命令仍返回旧代际成功回执与旧游标；`receipt()` 重授后仍返回旧回执。ED-05 t7/T02 C08：新授权 baseline 旧游标不跨用，receipt 仅在当前授权/代际 basis 下证明结果。 | `source_receipt` 新增 `coverage`、`generation`、`access_epoch` 列及 outcome/coverage 一致性 CHECK；提交时持久化当时 basis。`commitRequirement/commitDeployment` 查得 prior 后先校验 `prior.generation===input.generation && prior.access_epoch===partition.access_epoch`，不符返回 `stale-generation`（不再继续 digest/plan 比较，也不重放旧 cursor）；旧命令仍占用旧 command 键，新代际需新命令走新 baseline CAS。`receipt()` 查询同一代际/epoch 校验，旧代际回执返回 `{status:'stale-generation'}`；当前代际返回新增 `coverage/generation/accessEpoch` 字段。 | 第 5 例（部署）与第 6 例（需求对称）重授 gen3 后：`receipt(dep-base)`/`receipt(req-1)` → `stale-generation`；旧 gen1 命令 → `stale-generation`；**以当前 gen3 + 新 baseline expectedCursor `dep-c0:g3`/`req-c0:g3` 重试旧 command id/digest/plan → `stale-generation`**（不再 replay 旧 gen1 结果）；`raw snapshot` 前后完全一致；随后使用新命令 `dep-gen3-baseline` / `req-gen3-baseline` 成功，当前代际回执 `generation=3, coverage=partial/complete`。 |
| **F3 medium** | 重放结果混用历史 outcome/cursor 与当前 `partition.coverage`，产生 `outcome:partial,cursor:dep-c0,coverage:complete` 或 `outcome:complete,cursor:dep-c1,coverage:unknown` 的自相矛盾结果；旧测试固化了该错误。 | `replayResult(prior, command, digest, planDigest)` 移除 partition 参数，`outcome`、`coverage`（`prior.coverage`）、`cursor`（`prior.committed_cursor`）全部取该回执自身持久化值；当前分区水位仅由 `checkpoint()` 单独查询。 | 第 1 例：dep-2 提交后再重放 dep-1 → `outcome=partial, coverage=partial, cursor=dep-c0`；重放 dep-2 → `outcome=partial, coverage=partial, cursor=dep-c0`；req-1 重放 → `complete/complete/req-c1`。第 10 例：需求推进到 req-c3 后重放 req-1/req-2 分别返回其自身 `req-c1`/`req-c2` 与 `complete/complete`，事件/回执/快照不变。 |
| **F4 low/medium** | 需求源更高 revision 但计划日期未变时，`updated_seq` 被重置为 NULL，丢失与已提交改期事件的审计关联。 | `selectRequirementFact` 增读 `updated_seq`；`commitRequirement` 取 `previousUpdatedSeq`，仅当本次确实插入新改期事件时把 `updatedSeq` 设为新事件 seq，否则保留原值写入事实更新（knowledge refresh 仍更新 source_version/observed_at）。 | 新增第 10 例：req-1（v8, 18→20）后 `requirement_fact=[REQ-050,2026-12-18,2026-12-20,8,T0,updated_seq=1]`；req-2 同日期 20、revision 9、T_RECOVERY 完整提交 `ok complete cursor=req-c2 events=0`，事实变为 `[...,20,9,T_RECOVERY,updated_seq=1]`（保持 1，非 null），事件仍仅 seq1，req-2 回执 seq=null；req-3 真实改期 20→22 v10 后事实 `[...,22,10,10:20:00,updated_seq=2]`，事件新增 seq2。 |
| **F5 low/medium** | 部署 `incomplete` 分支只检查最后提供的页 `terminalCursor===null`，漏查非末页；带矛盾 `terminalCursor='dep-c1'` 的非末页畸形读单元被接受并提交事实。 | `validateDeploymentReadUnit` 在分支判定前统一检查所有非末页：`nextPageToken` 必须非空、`terminalCursor` 必须为 `null`（`status=ok` 与 `incomplete` 共用）；`incomplete` 仍要求最后提供页 `nextPageToken` 非空且 `terminalCursor===null`；`ok` 仍要求末页 `nextPageToken=null` 且有合法终端标记（但 F1 下 terminalCursor 不成为水位）。 | 新增第 11 例：复核反例 `status=incomplete,totalPages=3,pages=[page1(dep-t1→dep-t2, terminalCursor:'dep-c1'), page2(dep-t2→dep-t3, terminalCursor:null)], failedPage:3` → `{status:'invalid'}` 零写入（原始快照不变）；`status=ok` 非末页带 `terminalCursor` 同样 `invalid` 零写入；`incomplete` 单页最后提供页带 `terminalCursor` → `invalid` 零写入；随后合法 incomplete `dep-1` 仍正常 partial 提交 DEP-7 running。 |

### 复核观察：重授后、新 baseline 读取前的 Context/Perception（已明确文档化并加回归）

- 行为：A 对部署源撤权重授（gen3，`cursor='dep-c0:g3'`、`coverage='unknown'`）后，在尚未完成新代际基线读取前，`openView('A').query(requirements.situation.read)` 与 `runtime.req050Perception('A')` 仍返回可用结果：`deployment.outcome='failed', known=true, coverage='unknown', limitations=['source-unknown'], runs=[DEP-7 failed v7, DEP-8 succeeded v2]`，合并 `quality={coverage:'partial', limitations:['source-unknown']}`（同时需求排期已观测为 planned `2026-12-22`、complete）。见第 5 例 `retainedAfterGrant` 断言。
- 明确语义：**`known=true`/`outcome='failed'` 仅指保留的历史已验证失败事实，不代表新代际当前的完整覆盖或新基线结论**；当前代际覆盖明确为 `unknown`，绝不出现 `complete`。这不是旧授权泄漏：撤权期间及重启后 A 的 Situation/Perception/部署 checkpoint/receipt/notifications 均 `unavailable`；只有重新获准后的同一主体才能读到持久历史事实。待 gen3 新 baseline partial 提交后覆盖变 `partial`，结果仍保持 `outcome='failed', coverage='partial', quality='partial'`（与 F1 一致，永不 complete）。若未来要求重授后新基线完成前隐藏旧事实，应作为独立设计决定调整；当前切片保留该历史可读语义并测试固定。

## 原目标与本次交付摘要

在 #49 R-101 单链分页失败之外，用 REQ-050 的需求合成来源与部署合成来源验证独立账户范围、覆盖与进度，并把结果贯通到真实生产入口的 Context/Perception 消费方：

| issue #66 验收点 | 实际交付与可复跑证据 |
| --- | --- |
| 需求 + 部署两个合成来源的采集、独立账户范围/覆盖/进度、读单元事务、回执、授权查询贯通消费方 | 强类型 `SourceUnitIdentity`（C08 ReadUnitKey 字段）、`req050DatabasePath` 受管入口、`runtime.req050()` 采集/回执/检查点/通知/授权管理、`openView(subject).query({capability:'requirements.situation.read', requirementId:'REQ-050'})`、`runtime.req050Perception(subject)`。 |
| 部署源第二页失败时需求源正常提交改期 | 第 1 例（先提交需求源改期，再部署源第二页失败后的 partial）与第 8 例（部署源先失败并 partial，需求源随后仍提交完整改期）PASS；第 7 例部署源 `SQLITE_BUSY` 后需求源仍提交成功。 |
| 只有获准独立正向组可记 partial | 部署分区批准组仅 `deployment-run-fact`；第 3 例与第 9 例：未批准组 `deployment-other`（incomplete 或 status=ok 两页齐全）→ `not-approved` 零写入；仅派生聚合 summary → `incomplete` 零写入；批准+未批准/聚合混合只提交批准运行事实；需求分区无 partial 计划（incomplete 读单元返回 `incomplete`）。 |
| 部署父游标不得推进、不得宣称 complete | 所有部署读取（含 status=ok 两页齐全）仅 partial：`parent_cursor` 始终为基线代际值（gen1 `dep-c0`；重授 gen3 `dep-c0:g3`），`coverage='partial'`（无获批事实时 `unknown`），`lastSuccessfulReadAt=null`、`lastCompleteAt=null`；`checkpoint_version` 仅部分观测元数据/CAS 版本。F1 回归逐项断言原始表、回执与消费端。 |
| 恢复后依回执续采，DEP-7 失败只记一次 | 恢复前查 `receipt('dep-1')`：`outcome=partial, coverage=partial, generation=1, accessEpoch='req050:deployments:g1', committedCursor='dep-c0', token 原值, seq=2`；`dep-2` status=ok 两页完整内容仍是 partial、仍从 `expectedCursor='dep-c0'` 续采：`DEP-7 running v6` 按稳定 occurrence 去重，`DEP-7 failed v7` 只插入一次事件/事实/通知；精确重放、异 digest/异 plan 冲突、重连 backfill 重读、status=ok 全重复读取均不新增 DEP-7 失败事件。 |
| 重连补采不得补造实时通知 | backfill（status=ok 读取）首次观测 DEP-7 failed、DEP-8 succeeded、DEP-9 failed → 4 事件全 `delivery='backfill', cause='backfill'`、`notifications=0`、通知台账空；之后 live 读同一历史不补发；新 live 失败 DEP-10 通知恰 1 条；后续 backfill DEP-11 failed 落事实但零通知；DEP-7 failed 始终 1 事件。 |
| 交叉使用来源账户、旧代际结果、重复分页令牌不得污染另一分区 | 第 4 例：交叉账户、错误 scope/sourceInstanceId/cursorContractVersion、跨源页、重复/外来/断链令牌、错误来源身份、单页冒充完整、陈旧游标、旧版本/同版本异状态冲突均被拒；每次拒绝前后原始 SQLite 全表快照 deepEqual 零变化，之后两分区仍可独立使用。第 5/6 例覆盖旧代际零写入。 |
| 确认撤权立即阻断该源 | 撤销 A 的部署授权后同一 store 与已打开 ViewClient 的部署采集、回执/通知查询、合并 Context/Perception 立即 `unavailable`；需求分区检查点/回执/继续采集不受影响；重启不复活；对称撤销需求源只阻断需求源；重授后旧 generation 回执/重放被拒。 |
| 缺页不得推断删除、完成或全覆盖 | 第 3 例第二段：status=ok 基线只 partial 提交已知事实；随后 incomplete 页仅给新 `DEP-9 running v3`、省略 DEP-7/DEP-8，仍保留其事实、不删除、不推断成功、不刷新任何完成时间，父游标始终 `dep-c0`、覆盖 partial；需求未观测时 `schedule.coverage='unknown'`、计划 `2026-12-18`、`rescheduled=false`，不被部署数据补齐。 |
| Context/Perception 区分已知改期与部署情况未知 | 初始：`schedule coverage unknown/rescheduled=false`，`deployment outcome unknown coverage unknown runs[]`；需求源提交后：`plannedDate=2026-12-20, occurrences=[18→20], schedule.coverage=complete`，而 `deployment outcome='unknown', known=false, coverage='unknown', runs=[]`；部署 partial 仅 `DEP-7 running v6` 时仍 `outcome='unknown', known=false, coverage='partial'`；状态 ok 两页也只让已验证失败事实支持 `outcome='failed', known=true`，但 `coverage='partial', limitations=['source-partial'], quality coverage='partial'`，**永不 complete**。 |
| 交付双源时序、分区水位、事实与回执差分及实际授权查询结果 | 见下文各表；测试用第二 `DatabaseSync` 连接直接读取临时 SQLite 原始表逐行 deepEqual，同时经生产入口查询检查点/回执/通知/Context/Perception。 |
| 真实生产入口到消费端组合验证、反例/变异并恢复 | 受管入口 `createManagedBackendRuntime({req050DatabasePath})` → `start` → `runtime.req050().apply*ReadUnit` → `openView(subject).query(requirements.situation.read)` / `runtime.req050Perception(subject)`；临时 SQLite。8 个生产源码变异实跑均预期 FAIL，逐次恢复重建后全套 PASS。 |

## 设计对应（DD-05 / T02 / XCON-01/09）

| 原文要求 | 本次实现 |
| --- | --- |
| DD-05 §3：ReadUnitKey 含 package/instance/sourceInstanceId/stream/capability/scope/cursorContractVersion；账户绑定、generation、cursor 属执行 basis | `contracts/sources.ts` 定义身份与命令/结果 DTO；`sourcePartitionKey(unit)` 只从 8 个 C08 身份字段序列化分区键；账户、authorization generation、accessEpoch、父游标、checkpoint version 独立存储并在写事务校验。 |
| DD-05 §3：每页校验重复/循环令牌、来源身份、连续性、终止证据；页失败丢弃未提交数据 | `domains/adapter/read-unit.ts` 纯域白名单字段/schema、来源实例/scope/capability 精确匹配、页号/总页数、`pageToken` 唯一且命名空间匹配（需求 `req-`/部署 `dep-`）、`nextPageToken` 链、非末页 `terminalCursor=null`（F5）、末页终端规则、运行/聚合项字段校验；畸形/重复/断链/跨源一律 `invalid` 不进入事务。 |
| ED-05:114/276、RT-04、DD-05 §4：普通分页只能提交已批准独立正向组为 partial；末页不等同全量、不推进全量水位、不宣称 complete、不做缺失删除 | 部署分区唯一计划 `deployment-partial`（无 complete 变体）；`status=ok` 两页齐全与 `status=incomplete` 同一路径，只把 `deployment-run` 正向观测按 `groupKey` 交 store 按受信批准组过滤；`deployment-summary` 派生聚合永不提交；store 只 `updatePartitionPartial`，父游标/完成时间不变；receipt `outcome=partial, coverage=partial, committed_cursor=当前父游标`。 |
| DD-05 §5/C08：短事务、回执先于重试、幂等命令 + digest、稳定 occurrence 去重 | 单私有 SQLite 连接，WAL + FULL synchronous + FK + busy_timeout；每个写入 `BEGIN IMMEDIATE`；授权先于 payload 解释（`gate`），事务内重查 grant/account/generation/receipt/cursor CAS/批准组；`source_receipt(partition_key,command)` 持久化 digest、plan_digest、outcome、coverage、generation、access_epoch、token、seq、committed_cursor；同命令同 digest/plan 且同代际返回原 token/outcome/coverage/cursor 且 `events=0,notifications=0`；异 digest/异 plan → `conflict`；旧代际 → `stale-generation`；`source_event(partition_key, occurrence_key)` 唯一 + `selectOccurrence` 去重（DEP-7 failed 键 `run:DEP-7:status:failed:v7`）。 |
| DD-05 §4/§6：来源能力独立、撤权立即 fence、不伪造实时通知 | 需求/部署两独立分区（独立账户 `acct-req-7`/`acct-dep-3`、scope、generation/accessEpoch、批准组、父游标、覆盖、事实/回执/通知）。撤权删除该分区 grant、递增 generation/epoch、重置父游标 `baseline:gN`、覆盖 `unknown`、清完成/成功/观察时间；gate 与写事务先校验授权，撤权后旧结果/旧回执重放立即被拒，重启 seed 不复活。通知仅在新插入部署 failed 事件且受信 `mode='live'` 时写 `source_notification`；backfill 永不写通知表。 |
| DD-04/DD-06：Context 只做授权投影不写事实；Perception 只确定性派生不读存储/模型/时钟 | `domains/context/situation.ts` 纯投影：deployment 覆盖只可能 `partial`/`unknown`（声称 complete 也 fail closed→unknown），仅已验证 failed run 事实支持 `outcome='failed'`，否则 `unknown`；overall `quality.coverage` 只可能 `partial`/`unknown`；`s1:` 内容版本与深冻结。`domains/perception/index.ts` `deriveReq050Perception(contextResult)` 只映射，显式保留 `known=false/outcome='unknown'`。 |
| 复用 #49 机制、不重做/不破坏 R-101 | 未改 `r101-store.ts` schema/行为；新 store 沿用同受管生命周期、单 owner、WAL/FULL/FK 检查和短事务/回执/代际/授权纪律，独立 `req050DatabasePath` SQLite 文件，不污染 M2 行断言；既有 R-101/Delta/Snapshot/#61 测试全部保持通过。 |

### 公开入口与改动文件

真实入口为 `@worknerve/dsh-plugin/backend` 的 `createManagedBackendRuntime(options)`：

- `createManagedBackendRuntime({ req050DatabasePath })`：仅提供该路径时打开 REQ-050 合成源 store；关闭运行时一并关闭；未提供时既有行为不变。
- `runtime.req050()`：
  - `applyRequirementReadUnit(command)` / `applyDeploymentReadUnit(command)`：受信采集入口。命令含 `unit`、`subject`、`account`、`generation`、`mode`、`command`、`digest`、`expectedCursor`、`readUnit`。
  - `checkpoint({ subject, source })`：当前授权水位/覆盖/账户/generation/批准组/时间戳。
  - `receipt({ subject, source, commandId })`：当前代际授权回执；旧代际 `stale-generation`。
  - `notifications({ subject, source })`：授权实时失败通知台账。
  - `revoke({ subject, source })` / `grant({ subject, source })`：合成权威授权管理；变更递增该分区 generation/accessEpoch、重置基线并唤醒视图失效通知。
- `runtime.openView(subject).query({ capability:'requirements.situation.read', requirementId:'REQ-050' })`：真实 `ViewClient` 消费入口，也支持既有 `connectView`；拒绝分页/游标选择器 `invalid-request`，未知能力 `unsupported`，未知需求/未授权/撤权统一 `unavailable`。
- `runtime.req050Perception(subject)`：最小 Perception 消费入口，只消费 Context 纯投影结果。

改动文件（相对 base `4a283de`，15 文件含本报告；功能/测试提交 `23ce421` 为 14 文件）：

| 文件 | 变更 |
| --- | --- |
| `packages/contracts/src/sources.ts`（新） | REQ-050 合成双源共享类型：身份、页/项、校验命令、归一化计划（部署无 complete 变体）、回执 DTO（含 coverage/generation/accessEpoch/stale-generation）、Situation 原始快照与 `sourcePartitionKey`。 |
| `packages/contracts/src/view.ts` | 加法定义 `RequirementSituationResult`/`SituationLimitation`/`SituationDeploymentCoverage`；`deployment.coverage` 与 `quality.coverage` 收窄为 `partial │ unknown`；`ViewQueryResult` 并入新能力结果；既有形状不变。 |
| `packages/contracts/package.json` | 仅新增私有导出 `./sources`；无新依赖、无锁文件变更。 |
| `packages/worknerve/src/domains/adapter/read-unit-key.ts`（新） | 纯域 `resolveReadUnitKey`。 |
| `packages/worknerve/src/domains/adapter/read-unit.ts`（新） | 纯域需求/部署读单元校验与归一化计划：页令牌链/来源绑定/非末页终端证据统一校验；部署只生成经 `groupKey` 分组的 `deployment-partial` 计划，无 `deployment-complete`。 |
| `packages/worknerve/src/domains/context/situation.ts`（新） | 纯 Context Situation 投影：deployment 覆盖仅 partial/unknown（未知/声称 complete 均 fail closed 不信任为完整）、quality 永不 complete、`s1:` 版本与深冻结。 |
| `packages/worknerve/src/domains/perception/index.ts` | 加法 `deriveReq050Perception`（类型同步收窄）；既有 R101 派生不变。 |
| `packages/worknerve/src/infrastructure/req050-store.ts`（新） | 双分区窄 SQLite 事务 owner：seed、gate、requirement complete / deployment partial-only commit、批准组过滤、回执代际/覆盖持久化与重放、occurrence 去重、通知台账、授权查询、撤权/重授、Situation 已提交快照读取、F4 updated_seq 保留。 |
| `packages/worknerve/src/infrastructure/sqlite-foundation.ts` | 加法 `openReq050Store`，采用与 R-101/Delta 相同连接/PRAGMA 检查。 |
| `packages/worknerve/src/composition/index.ts` | `ManagedRuntimeOptions.req050DatabasePath`、受管 store 生命周期、`req050()`、`req050Perception`、`openView` situation resolver（store 授权 + 可选 `ports.access` 仅可收窄）。 |
| `packages/worknerve/src/capabilities/index.ts` | `ViewClientOptions.situation` 注入与新能力分支；分页选择器仍拒绝。 |
| `packages/worknerve/src/capabilities/view-snapshot.ts` | 仅 3 行类型守卫：`deliveryRefs` 对共享 `status:'ok'+requirementId` 形状的新结果返回空引用；Snapshot 行为不变。 |
| `tests/fixtures/source-isolation.mjs`（新） | 公开合成 fixture：身份、账户、页/项构造器、失败页构造器、固定合成时刻；`deploymentOkReadUnit`（status=ok 普通分页，非完整单元语义）；`terminalCursor` 注释明确仅终端证据。 |
| `tests/integration/source-isolation.test.mjs`（新/整改） | 11 个从受管生产入口到消费端的集成用例；覆盖 F1–F5 新反例、原始 SQLite 快照/回执列差分、Context/Perception 输出、撤销重授、外部锁回滚。 |
| `docs/reports/WN-M3-SOURCE-ISOLATION.md`（本报告） | 交付、F1–F5 整改与验证报告。 |

未改动：根配置、CI、锁文件、根/包依赖清单（仅 contracts 包 exports 新增 `./sources`）、`r101-store.ts`、`delta-store.ts`、R-101/Delta 既有测试、#10 冻结资产、治理脚本、权威设计正文。

> 注意：`source_receipt` 新增了 `coverage/generation/access_epoch` 三列。旧首版候选创建的本地合成 DB 文件不会被自动迁移；本轮测试全部使用新临时 SQLite 文件。真实部署/迁移不在本切片范围。

## 合成身份、分区与不变量

| 分区 | sourceInstanceId / stream / capability / scope / cursorContractVersion | 账户 | 初始 generation / 父游标 / 覆盖 | 批准独立正向组 |
| --- | --- | --- | --- | --- |
| requirements | `synthetic-requirements` / `requirements` / `requirements.read` / `workspace-a` / `req-pagination/v1` | `acct-req-7` | `1` / `req-c0` / `unknown`（初始事实 `REQ-050` 原计划=当前=`2026-12-18`，source_version 0） | `[]` |
| deployments | `synthetic-deployments` / `deployments` / `deployment.read` / `environment-prod` / `deployment-pages/v1` | `acct-dep-3` | `1` / `dep-c0` / `unknown`（无运行事实） | `['deployment-run-fact']` |

- `source_partition.parent_cursor` 是父集合水位；需求源 `requirements.read` 合成来源被视为可信完整 unit（#49 同源模型），完整两页提交才推进 `req-c0→req-c1→…`、`coverage='complete'`、刷新 `lastSuccessfulReadAt/lastCompleteAt/lastObservedAt`。**部署源 `deployment.read` 是 ordinary pagination without consistency token**：所有成功读取只可能 partial，`parent_cursor` 永不因读取推进（仅撤权/重授重置到新代际 baseline `dep-c0:gN`），`lastSuccessfulReadAt/lastCompleteAt` 永不写入，`coverage` 仅 `partial`/`unknown`；`checkpoint_version` 是部分观测/回执 CAS 元数据版本，不是水位。
- `terminalCursor` 在部署页中仅作为终端页证据字段被严格校验（非末页必须 null，末页 ok 必须有合法标记），**绝不写入计划、回执或父游标**；若未来要推进完整部署水位，必须另行引入并评审获准的一致性证明/独立 segment cursor 契约，超出本切片。
- `source_event(partition_key, occurrence_key)` 唯一：需求改期 `reschedule:<prior>-><next>:v<revision>`；部署状态 `run:<runId>:status:<status>:v<sourceVersion>`。同一 run 首次观测或状态改变产生事件；同版本同状态重复读取跳过；较旧版本回滚 `stale-version`；同版本异状态回滚 `conflict`；整个部署读单元任一候选失败/冲突全部回滚。
- `source_receipt(partition_key, command)` 保存 digest、plan_digest、outcome、coverage、generation、access_epoch、token、seq、committed_cursor，并有 `(outcome='complete' AND coverage='complete') OR (outcome='partial' AND coverage='partial')` CHECK。精确重放校验当前代际/epoch 且返回回执自身 outcome/coverage/cursor；同命令异 digest/plan → `conflict`；旧代际 → `stale-generation`（旧命令键不复用，需新命令新 baseline）。
- `source_notification` 只在新插入部署事件 `next_state='failed'` 且命令 `mode='live'` 时插入，主键为事件 seq；`mode='backfill'` 永不插入。通知台账仅表达合成失败告警，不是通用宿主推送/业务提醒。
- 授权先于 payload 解释：`runtime.req050()` 先经 `gate` 检查分区/当前 grant/账户/generation（撤权/旧代际/错账户不解析读单元），校验后写事务内再次完整重查。

## 实际纵向路径

测试只消费构建产物 `@worknerve/dsh-plugin/backend`（`packages/*/dist`）：

1. `createManagedBackendRuntime({ req050DatabasePath: <临时目录>/req050.sqlite })` → `await runtime.start()`。
2. `runtime.req050().applyRequirementReadUnit` / `applyDeploymentReadUnit`：可信调用方传入合成来源页/失败结果 → Adapter 纯域 `resolveReadUnitKey` + `gate` → `validateRequirementReadUnit`（需求）或 `validateDeploymentReadUnit`（部署，只产生 partial 组计划）→ store 短事务重查授权/generation/账户/回执/父游标 CAS/批准组 → 原子写事实/事件/回执/水位（及 live 失败通知）→ 提交后 `notifyViewChange()`。
3. `runtime.openView('A').query({capability:'requirements.situation.read', requirementId:'REQ-050'})`：真实 `createViewClient` 分支 → 受管 composition 绑定的 `situationResolver` → store `readSituationSnapshot` 同一读事务检查两分区授权并读已提交表 → `projectRequirementSituation` 纯投影/深冻结 → ViewClient 返回。
4. `runtime.req050Perception('A')`：store 授权读取已提交快照 → Context 纯投影 → `deriveReq050Perception` 确定性派生。Perception 不读数据库/模型/时钟。
5. `runtime.req050().checkpoint/receipt/notifications/revoke/grant`：同一受管 store 窄接口。
6. 测试用第二连接 `DatabaseSync(path)` 读取原始 SQLite（`source_partition/source_grant/requirement_fact/deployment_run_fact/source_event/source_receipt/source_notification`）做事实/回执/事件/通知/水位差分；不是只测孤立 codec。

## 双源时序、分区水位、事实与回执差分（F1 整改后实际断言值）

以下为 `source-isolation.test.mjs` 第 1 例实际断言值（固定合成日期 2026-12-15；时间为合成字面值，不是真实平台时间）：

| 步骤 | 动作/源结果 | 需求分区 | 部署分区 | 事件/通知增量 |
| --- | --- | --- | --- | --- |
| t0 初始 | 无采集 | gen1 cursor `req-c0` coverage `unknown` version0 last*=null | gen1 cursor `dep-c0` coverage `unknown` version0 last*=null | 0 / 0 |
| t1 需求改期 | `req-1` live 完整两页 `REQ-050` 12-18→12-20，revision 8，`req-t1→req-t2`，terminal `req-c1` | `ok complete replayed=false cursor=req-c1 coverage=complete events=1`；version1 lastSuccessful=lastComplete=lastObserved=`2026-12-15T10:00:00+08:00` | 不变 | 需求 `reschedule:2026-12-18->2026-12-20:v8` 1 条；通知 0 |
| t2 部署第二页失败 | `dep-1` live `status=incomplete` 仅 page-1 有效；`DEP-7 running v6`（group `deployment-run-fact`）；failedPage=2 | 不变（req-c1/complete/version1） | `ok partial cursor=dep-c0 coverage=partial events=1 notifications=0`；version1 lastObserved=`10:00:00`，lastSuccessful/lastComplete 仍 null | 部署 `run:DEP-7:status:running:v6` 1 条；通知 0 |
| t3 依回执恢复 | 先 `receipt(dep-1)` → `partial/coverage=partial/committedCursor=dep-c0/token 原值/seq=2/generation=1/accessEpoch=req050:deployments:g1`；再 `dep-2` live `status=ok` 两页齐全（t=10:10）从 `expectedCursor=dep-c0` 续采 | 不变 | **仍 partial**：`ok partial cursor=dep-c0 coverage=partial events=2 notifications=1`；version2 lastObserved=`2026-12-15T10:10:01+08:00`，lastSuccessful/lastComplete 仍 null；`parent_cursor` 始终 `dep-c0` | 新增 `run:DEP-7:status:failed:v7`（prior running→failed，仅 1 次）+ `run:DEP-8:status:succeeded:v2`；running v6 重读去重；通知 1 条仅 DEP-7 |
| t4 精确重放/冲突 | 重放 `req-1`/`dep-1`/`dep-2`；同命令异 digest；同命令同 digest 异 plan | 不变 | 不变 | 重放全部 `replayed=true, events=0, notifications=0`：req-1 `outcome=complete,coverage=complete,cursor=req-c1`；dep-1 `outcome=partial,coverage=partial,cursor=dep-c0`；dep-2 `outcome=partial,coverage=partial,cursor=dep-c0`；冲突 `conflict` 零写入 |

事实差分（原始 SQLite 行）：

| 阶段 | `requirement_fact`（requirement_id, original, planned_date, source_version, observed_at, updated_seq） | `deployment_run_fact`（run_id, status, source_version, observed_at, updated_seq） |
| --- | --- | --- |
| t0 | `REQ-050, 2026-12-18, 2026-12-18, 0, null, null` | 空 |
| t2 | `REQ-050, 2026-12-18, 2026-12-20, 8, 2026-12-15T10:00:00+08:00, 1` | `DEP-7, running, 6, 2026-12-15T09:55:00+08:00, 2` |
| t3 | 同上 | `DEP-7, failed, 7, 2026-12-15T10:00:00+08:00, 3`；`DEP-8, succeeded, 2, 2026-12-15T09:58:00+08:00, 4` |

回执差分（`source_receipt`：command, digest, outcome, committed_cursor, seq；另原始列 outcome/coverage/generation/accessEpoch 在 F1/F2/F4 回归逐行断言）：

| 阶段 | 回执 |
| --- | --- |
| t0 | 空 |
| t1 | `req-1, req-d1, complete, req-c1, 1`（原始 outcome=complete, coverage=complete, generation=1, access_epoch=`req050:requirements:g1`） |
| t2 | 增加 `dep-1, dep-d1, partial, dep-c0, 2`（原始 outcome=partial, coverage=partial, generation=1, access_epoch=`req050:deployments:g1`，`committedCursor` 指向未推进父游标） |
| t3 | 增加 `dep-2, dep-d2, partial, dep-c0, 4`（原始 outcome=partial, coverage=partial, generation=1, access_epoch=`req050:deployments:g1`；status=ok 两页也只记 partial）；t4 重放返回对应原 token，不新增行 |

最终分区水位（原始 `source_partition` 列：role, account_id, generation, parent_cursor, coverage, checkpoint_version, last_successful_read_at, last_complete_at, last_observed_at）：

| 分区 | t3/t4 最终行 |
| --- | --- |
| deployments | `deployments, acct-dep-3, 1, dep-c0, partial, 2, NULL, NULL, 2026-12-15T10:10:01+08:00` |
| requirements | `requirements, acct-req-7, 1, req-c1, complete, 1, 2026-12-15T10:00:00+08:00, 2026-12-15T10:00:00+08:00, 2026-12-15T10:00:00+08:00` |

事件与通知最终台账（seq 为全库事件序号）：

| seq | partition / occurrence_key | entity | prior→next | observedAt | delivery/cause | 通知 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | requirements / `reschedule:2026-12-18->2026-12-20:v8` | REQ-050 | 2026-12-18→2026-12-20 | `2026-12-15T10:00:00+08:00` | live/business | 无 |
| 2 | deployments / `run:DEP-7:status:running:v6` | DEP-7 | null→running | `2026-12-15T09:55:00+08:00` | live/business | 无 |
| 3 | deployments / `run:DEP-7:status:failed:v7` | DEP-7 | running→failed | `2026-12-15T10:00:00+08:00` | live/business | `source_notification(seq=3, DEP-7, failed)` 唯一 |
| 4 | deployments / `run:DEP-8:status:succeeded:v2` | DEP-8 | null→succeeded | `2026-12-15T09:58:00+08:00` | live/business | 无 |

`DEP-7` 且 `next_state='failed'` 的事件计数=1；DEP-7 失败通知计数=1；`lastCompleteAt` 两分区：部署永远 null，需求完成时写入。

### 消费端 Context / Perception 实际结果（F1 整改后）

`openView('A').query(requirements.situation.read)` 语义（省略 `s1:` 版本，测试另断言格式、确定性、状态变化版本改变与深冻结）：

| 时刻 | schedule（Context） | deployment（Context） | quality |
| --- | --- | --- | --- |
| t0 | original/planned=`2026-12-18`，rescheduled=false，occurrences=[]，coverage=`unknown` | outcome=`unknown`, coverage=`unknown`, limitations=`['source-unknown']`, runs=[] | coverage `unknown`, limitations `['source-unknown']` |
| t1 需求提交后 | planned=`2026-12-20`，rescheduled=true，occurrences=`[18→20]`，coverage=`complete` | outcome=`unknown`, coverage=`unknown`, limitations=`['source-unknown']`, runs=[] | coverage `partial`, limitations `['source-unknown']` |
| t2 部署 partial 后 | 同上（complete） | outcome=`unknown`, coverage=`partial`, limitations=`['source-partial']`, runs=`[DEP-7 running v6 @09:55]` | coverage `partial`, limitations `['source-partial']` |
| t3 状态 ok 两页读取后（仍 partial） | 同上（complete） | outcome=`failed`（仅因已验证 DEP-7 failed v7）, coverage=`partial`, limitations=`['source-partial']`, runs=`[DEP-7 failed v7 @10:00, DEP-8 succeeded v2 @09:58]`（按 runId 稳定排序） | coverage `partial`, limitations `['source-partial']`；**永不 complete** |

Perception `runtime.req050Perception('A')` 各时刻与 Context 一致：`rescheduled` false/true/true/true；`deployment.known` false/false/false/true；`deployment.outcome` unknown/unknown/unknown/failed；`deployment.coverage` unknown/unknown/partial/partial；`quality.coverage` unknown/partial/partial/partial。已知改期由 `plannedDate=2026-12-20, occurrences=[18→20], rescheduled=true, scheduleCoverage=complete` 表达；部署情况未知由 `outcome='unknown', known=false` 表达；partial 仅给出已验证正向事实（running v6），不解释为“未失败/成功/完成”，缺失页不产生负向结论；`outcome='failed'` 仅由已验证失败事实支持且覆盖保持 partial。

### F1 status=ok 普通分页专项反例（第 9 例实际断言值）

1. `deploymentOkReadUnit` 两页均 status=ok、页齐，但仅含未批准 `deployment-other` 运行事实 `DEP-UNAPPROVED failed v1`、`DEP-UNAPPROVED-2 failed v1` → 返回 `{status:'not-approved'}`；原始全表快照与 t0 完全一致（两事实均未写入、无回执/水位变化）。
2. 同一 status=ok 两页混合：page1 批准 `DEP-7 running v6`；page2 批准 `DEP-7 failed v7`、`DEP-8 succeeded v2` + 未批准 `DEP-UNAPPROVED failed v1` → 返回 `{status:'ok',outcome:'partial',cursor:'dep-c0',coverage:'partial',replayed:false,events:3,notifications:1}`；原始 `deployment_run_fact` 仅 `DEP-7 failed v7`、`DEP-8 succeeded v2`；事件仅 `run:DEP-7:status:running:v6`(seq1)、`run:DEP-7:status:failed:v7`(seq2)、`run:DEP-8:status:succeeded:v2`(seq3)，无 DEP-UNAPPROVED；通知 `[[2,'run:DEP-7:status:failed:v7','DEP-7','failed','2026-12-15T10:00:00+08:00']]`；分区行 `deployments, acct-dep-3, 1, dep-c0, partial, 1, NULL, NULL, 2026-12-15T10:00:01+08:00`；回执原始行 `dep-ok-mixed, partial, partial, 1, req050:deployments:g1, dep-c0, 3`；Context `deployment={outcome:'failed',coverage:'partial',limitations:['source-partial'],runs:[FAILED_7,SUCCEEDED_8]}`, `quality={coverage:'partial',limitations:['source-unknown','source-partial']}`（需求未观测）；Perception `known=true,outcome='failed',coverage='partial',quality.coverage='partial'`。
3. 再次 status=ok 全重复读取 `dep-ok-again` → `{status:'ok',outcome:'partial',cursor:'dep-c0',coverage:'partial',events:0,notifications:0}`；分区 `dep-c0/partial/version2/lastObserved 10:15:01/lastSuccessful NULL/lastComplete NULL`；事实/通知不变（DEP-7 失败不重复通知）。

### 重连 backfill 与通知（第 2 例整改后）

- `dep-backfill-1`（status=ok 两页、`mode='backfill'`）从 `dep-c0` 读取历史 `DEP-7 failed v7`、`DEP-8 succeeded v2` 及从未 live 见过的 `DEP-9 failed v1`：`outcome=partial,cursor=dep-c0,coverage=partial,notifications=0`；4 条事件全部 `delivery='backfill',cause='backfill'`，`source_notification` 空；Context `outcome='failed',coverage='partial',quality.coverage='partial'`。
- 随后 live 同历史 `dep-live-1`：`outcome=partial,cursor=dep-c0,coverage=partial,events=0,notifications=0`，不追溯旧历史为实时。
- live 新 `DEP-10 failed v1`：`outcome=partial,cursor=dep-c0,coverage=partial,events=1,notifications=1`；通知台账仅 `seq=5, occurrenceKey='run:DEP-10:status:failed:v1', runId='DEP-10'`；精确重放 `outcome=partial,coverage=partial,cursor=dep-c0,events=0,notifications=0`。
- 之后 backfill 新 `DEP-11 failed v1`：`outcome=partial,cursor=dep-c0,coverage=partial,events=1,notifications=0`；台账仍仅 DEP-10；DEP-7 failed 始终 1 事件。

### 缺页不推断删除/完成/全覆盖（第 3 例第二段整改后）

- status=ok 基线 `dep-base` live 仅 partial：`DEP-7 failed v7`、`DEP-8 succeeded v2`，父游标 `dep-c0`、覆盖 `partial`、`lastSuccessfulReadAt=null`、`lastCompleteAt=null`、version1、`lastObservedAt=10:00:01`；事实 updated_seq DEP-7=2、DEP-8=3。
- 随后 `dep-next-partial`（incomplete 仅 page-1 给新 `DEP-9 running v3`，省略 DEP-7/DEP-8，`expectedCursor='dep-c0'`）→ `outcome=partial,cursor=dep-c0,coverage=partial,events=1,notifications=0`；分区 `deployments, acct-dep-3, 1, dep-c0, partial, 2, NULL, NULL, 2026-12-15T10:20:00+08:00`；事实三条并存：DEP-7 failed v7 (updated_seq2)、DEP-8 succeeded v2 (3)、DEP-9 running v3 (4)；无删除/完成事件。
- Context：`deployment.outcome='failed', coverage='partial', limitations=['source-partial'], runs=[FAILED_7,SUCCEEDED_8,DEP9 running v3]`；`quality={coverage:'partial',limitations:['source-unknown','source-partial']}`；需求 `schedule.coverage='unknown'`, plannedDate=`2026-12-18`, rescheduled=false；Perception `known=true, outcome=failed, coverage=partial`，`rescheduled=false, scheduleCoverage=unknown`。

### F4 / F5 专项（第 10、11 例整改后）

- F4：需求 `req-1` v8 18→20 后事实 `[REQ-050,2026-12-18,2026-12-20,8,T0,updated_seq=1]`；`req-2` 同日期 20、revision 9、observedAt=`T_RECOVERY`、terminal `req-c2` → `ok complete cursor=req-c2 coverage=complete events=0`；事实 `[...,20,9,T_RECOVERY,updated_seq=1]`（保持 1），事件仍仅 seq1，回执原始行 `req-2, complete, complete, 1, req050:requirements:g1, req-c2, NULL`；`receipt(req-2)={status:'ok',...,outcome:'complete',coverage:'complete',generation:1,accessEpoch:'req050:requirements:g1',committedCursor:'req-c2',seq:null}`；`req-3` 真实改期 20→22 v10 事件 seq2、事实 `[...,22,10,10:20:00,updated_seq=2]`。F3 重放 `req-1`/`req-2` 分别返回自身 `complete/complete/req-c1`、`complete/complete/req-c2`，快照不变。
- F5：复核畸形 `incomplete,totalPages=3,[page1 带 terminalCursor dep-c1, page2 null],failedPage=3` → `{status:'invalid'}` 原始快照零变化；`status=ok` 非末页带 terminalCursor → `invalid` 零变化；`incomplete` 最后提供页带 terminalCursor → `invalid` 零变化；随后合法 incomplete `dep-1` 仍 `ok partial cursor=dep-c0 coverage=partial events=1`，事实仅 `DEP-7 running v6`。

## 实际授权查询结果（第 1、4、5、6 例整改后）

| 主体 / 状态 | checkpoint req | checkpoint dep | 回执/通知 | Context Situation | Perception |
| --- | --- | --- | --- | --- | --- |
| A 初始 | gen1 `acct-req-7` cursor `req-c0` unknown approvedGroups [] | gen1 `acct-dep-3` cursor `dep-c0` unknown approvedGroups `['deployment-run-fact']` | 空/空 | t0 | t0 |
| B（未授权） | unavailable | unavailable | unavailable | unavailable（`openView('B')`；未知需求同） | unavailable |
| A 需求提交后 | gen1 `req-c1` complete version1 last*=T0 | 同初始 | req-1 回执 token 匹配、seq1 | t1 | t1 |
| A partial 后 | 同上 | gen1 `dep-c0` partial version1 lastObserved T0，lastSuccessful/lastComplete null | dep-1 回执 partial/coverage partial/dep-c0 seq2 token 匹配；通知空 | t2 | t2 |
| A 恢复（status=ok）后 | 同上 | gen1 `dep-c0` partial version2 lastObserved T_RECOVERY_PAGE2，lastSuccessful/lastComplete null | dep-2 回执 partial/coverage partial/dep-c0 seq4 token 匹配；通知唯一 DEP-7 | t3 | t3 |
| A 撤销部署源 | 仍 ok（cursor `req-c1`，回执 req-1 可查） | unavailable（checkpoint/receipt/notifications/采集/replay 全部） | 部署回执/通知 unavailable | unavailable | unavailable |
| 重启后（部署仍撤权） | 仍 ok（随后需求采集推进到 `req-c2` plan 22 rev9） | unavailable（seed 不恢复 grant） | — | unavailable | unavailable |
| A 重授部署源、新 baseline 前 | 同上 | gen3 cursor `dep-c0:g3` coverage unknown lastCompleteAt null approvedGroups 同前；`receipt(dep-base)` → `stale-generation`；旧 gen1 命令/旧结果 → `stale-generation`；**gen3 携旧 command `dep-base`/digest/plan/expectedCursor `dep-c0:g3` → `stale-generation`** 零写入 | 见观察段 | 保留历史事实：`schedule planned=2026-12-22 complete`；`deployment outcome=failed, known=true, coverage=unknown, limitations=['source-unknown'], runs=[DEP-7 failed v7, DEP-8 succeeded v2]`；`quality={coverage:'partial',limitations:['source-unknown']}`；`known` 仅历史已验证失败，非当前完整覆盖 | 一致：`known=true,coverage=unknown,quality.partial` |
| A 重授部署源新 gen3 baseline 后 | 同上 | gen3 `dep-c0:g3` partial version4 lastObserved 11:10:01 lastSuccessful/lastComplete null | 新命令 `dep-gen3-baseline` 回执 `generation=3,coverage=partial`，events0/notifications0 | `deployment outcome=failed, coverage=partial, limitations=['source-partial'], runs=[FAILED_7,SUCCEEDED_8]`；quality partial `['source-partial']` | 一致，`known=true,coverage=partial`，永不 complete |
| A 撤销需求源（第 6 例） | unavailable | 仍 ok：gen1 cursor `dep-c0` partial version1→继续 live status=ok 读取 `dep-next` → partial cursor `dep-c0` coverage partial version2 lastObserved 10:30:01，新 DEP-9 failed live 通知 seq5 一条 | 需求回执 unavailable；部署回执照常 | unavailable（两分区缺一 fail closed） | unavailable |
| A 重授需求源 | gen3 cursor `req-c0:g3` unknown；`receipt(req-1)` → `stale-generation`；旧 gen1 命令/旧结果 → `stale-generation`；**gen3 携旧 `req-1`/digest/plan/expectedCursor `req-c0:g3` → `stale-generation`**；gen3 但旧游标 `req-c0` → `stale-cursor`；新命令 `req-gen3-baseline` gen3 → `ok complete cursor=req-c1 coverage=complete events=0`，历史 occurrence 保留 | gen1 不受影响，仍 partial dep-c0，通知仅 DEP-9 seq5 | 部署通知 seq5 仅 DEP-9 | 最终两源可用：schedule planned `2026-12-20`, occurrences `[18→20]`, complete；deployment outcome failed, coverage `partial`, limitations `['source-partial']`, runs `[DEP-7 failed, DEP-8 succeeded, DEP-9 failed]`；quality partial `['source-partial']` | 一致 `known=true, coverage=partial`，never complete |

## 关键反例与独立预期（自动化测试中）

- **F1 未批准/派生组**：部署 partial 携带 `deployment-other` 组 → `not-approved`；仅 `deployment-summary` 聚合 → `incomplete`；批准运行事实+聚合混合页只提交批准运行事实 1 条/回执 1 条，聚合无表/无事件/无回执；需求源 incomplete 返回 `incomplete`。status=ok 两页齐全的未批准/混合/全重复反例见第 9 例。
- **F2 旧代际**：撤权/重启/重授后 `receipt` 旧命令 stale-generation；旧 gen1 命令 stale-generation；当前 gen3 使用旧 command id/digest/plan/旧 baseline cursor stale-generation；两源对称；零写入原始快照相等。
- **F3 回执**：重放 own outcome/coverage/cursor，`dep-1` partial/dep-c0/partial 不回显当前或后来 complete/unknown；需求 req-1/req-2 在 req-c3 后重放仍分别 req-c1/req-c2。
- **F4**：同日期更高 revision 保留 `updated_seq=1`；真实改期才推进到新事件 seq2。
- **F5**：非末页/最后提供页/status=ok 非末页矛盾 terminalCursor 均 invalid 零写入；合法读取随后仍正常。
- **跨源/账户/令牌/版本**：交叉账户两向 → `account-mismatch`；错 scope/sourceInstance/cursorContract → `unavailable`；跨源页/重复令牌/外来命名空间/断链/改 scope 页/单页冒充完整 → `invalid`/`incomplete`；stale cursor/version/conflict（完整单元首候选新 DEP-9 也整体回滚）→拒绝；每次前后原始全表快照 deepEqual 零变化，之后两分区仍可独立提交。
- **撤权/重授**：撤销即不可见/不可采集/旧回执不泄露；重启不复活；重授新代际需新 baseline；保留历史事实观察语义见上文。
- **外部锁**：外部连接 `BEGIN IMMEDIATE` 时部署提交抛 `ERR_SQLITE_ERROR` errcode 5 `SQLITE_BUSY`，原始表零变化；释放后需求提交 seq1 成功、部署同一命令重试 `ok partial cursor=dep-c0 coverage=partial events=3 notifications=0`；原始分区 `dep-c0/partial/version1/lastSuccessful null/lastComplete null/lastObserved T0_PAGE2`；事实 DEP-7 failed v7 updated_seq3、DEP-8 succeeded v2 updated_seq4。
- **冻结**：成功 Context 结果深冻结，篡改抛 `TypeError`；B 未授权与未知需求同一 `unavailable`。

## 实际验证命令、环境与结果

环境：Windows 11（worktree `D:\itemPerson\dsh-worknerve-wt\m3-source-isolation`）；Node `v26.15.0`；SQLite 通过内置 `node:sqlite`；使用 worktree 内离线依赖直接入口（未运行 `pnpm` shim 包装，CI/PR 门禁待整合入口）。以下为最终恢复后源码/构建实跑结果（2026-12-15 SGT，整改候选 head `23ce421` + 本报告）：

| 命令 | 结果 |
| --- | --- |
| `node ./node_modules/typescript-native/bin/tsc -p tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | PASS，exit 0 |
| `node node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | PASS，4 projects（contracts/presentation/core/dsh-plugin） |
| `node --test tests/integration/source-isolation.test.mjs` | PASS，**11/11**（原 8 例更正期望 + 新 F1/F4/F3/F5 回归 3 例；约 2.5s） |
| `node --test tests/integration/*.test.mjs` | PASS，**351/351**（原 340 例全部保持 + 新 11 例；约 27.5s） |
| `node scripts/check-architecture.mjs` | PASS，exit 0；source graph 38 modules / 92 edges；contracts/sources、core 129 inputs、backend 130 inputs、client 2 inputs |
| `node --test tests/architecture/*.test.mjs` | PASS，36/36 |
| `node_modules/.bin/vitest.cmd run tests/foundation` | PASS，2 files / 18 tests |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | PASS，8/8 |
| `node --test scripts/tests/*.test.mjs` | PASS，49/49 |
| `node tests/harness/main.mjs` | PASS：`A: R-101 Release preparation · 2026-12-18`；`B: R-102 Intake review · 2026-12-21` |
| `git diff --check`；`git status --short` | PASS，无空白错误；提交后工作区干净 |

未运行（NOT RUN）：真实企业/平台/凭据/网络外发、真实 HTTP 采集器、真实外部 executor/SDK 兼容、浏览器 Playwright 实跑、真实 DSH 宿主探针、`--handover` 正式退出（M1 历史固定候选结论未改）、PR CI/推送/合并、独立复核（由 lead 更新评审工作区后另行安排）。这些不记为通过，也不构成阶段/产品验收依据。

## 关键断言变异测试（整改后临时修改生产源码，经重建实跑，最终已恢复）

每次仅改一个生产源，`nx run-many -t build --exclude dsh-worknerve --skip-nx-cache` 重建后运行 `node --test tests/integration/source-isolation.test.mjs`（11 例），随后 `git checkout -- <file>` 恢复并重建；最终 11/11、351/351 恢复 PASS，`git status --short` 为空：

| 变异 | 实跑结果（FAIL 证据） | 恢复 |
| --- | --- | --- |
| R1 F1 `updatePartitionPartial` 改为 `parent_cursor='dep-c1', coverage='complete'` | FAIL 9/11：第 1 例 checkpoint 实际 `cursor='dep-c1',coverage='complete'` 期望 `dep-c0/partial`；其余 partial 路径与 F1 新例同时失败 | 恢复重建 |
| R2 F1 绕过批准组过滤（`eligible = plan.groups`） | FAIL 2/11：第 3 例未批准组实际 `ok/partial/events1/notifications1` 期望 `not-approved`；第 9 例 status=ok 未批准组实际 `ok/partial/events2/notifications2` 期望 `not-approved` | 恢复重建 |
| R3 F2 提交重放忽略 generation/accessEpoch（两处 `false`） | FAIL 2/11：第 5 例部署 gen3 重试旧 `dep-base` 实际 `ok/partial/replayed:true/cursor:dep-c0` 期望 `stale-generation`；第 6 例需求 gen3 重试旧 `req-1` 实际 `ok/complete/replayed:true/cursor:req-c1` 期望 `stale-generation` | 恢复重建 |
| R4 F3 重放 `coverage` 强制 `'complete'` | FAIL 2/11：第 1 例重放 dep-1 实际 `coverage:'complete'` 期望 `'partial'`；第 2 例重放/回执覆盖断言失败 | 恢复重建 |
| R5 F4 `updatedSeq` 初始化为 null（不保留 previousUpdatedSeq） | FAIL 1/11：第 10 例 req-2 后事实实际 `updated_seq=null` 期望 `1`（其余字段 `[REQ-050,18,20,9,T_RECOVERY]` 相同） | 恢复重建 |
| R6 F5 移除非末页 `terminalCursor !== null` 拒绝检查 | FAIL 1/11：第 11 例畸形 incomplete 实际 `{status:'ok',outcome:'partial',cursor:'dep-c0',coverage:'partial',events:2,notifications:0}` 期望 `invalid` | 恢复重建 |
| R7 去掉通知插入 `mode==='live'` 条件 | FAIL 4/11：第 2 例 backfill 后通知实际 2 期望 0；第 5/6/7 例 backfill 路径通知非空 | 恢复重建 |
| R8 `revoke` 不删除 grant | FAIL 2/11：第 5 例撤销部署后 checkpoint 实际 `ok,cursor=dep-c0,coverage=partial` 期望 `unavailable`；第 6 例需求同 | 恢复重建 |

## 未测项、残余限制与已知缺口

- **仅合成纵向切片**：REQ-050 / DEP-7 / DEP-8 等、固定合成时间/计划日期/测试门槛均公开合成数据；未接真实需求平台、Jenkins/GitHub 或任何企业系统，未做真实网络/HTTP、真实凭据、真实 ACL 存储、真实外部 executor 或 SDK 包，不构成真实接入/生产验收。
- **部署源完整水位不在本切片**：按 F1，部署 `deployment.read` 是普通分页，无一致性证明/独立 segment cursor；所有读取只 partial、父游标不推进、无 `lastCompleteAt`，Context/Perception/quality 永不 complete。若未来需要部署完整覆盖或推进父游标，必须另行引入经批准的可靠一致性/segment cursor 契约与独立验收；`terminalCursor` 目前仅终端证据校验标记。
- **schema 变更**：`source_receipt` 新增 `coverage/generation/access_epoch` 列，旧首版候选本地合成 DB 文件需重建（本切片只使用临时合成 SQLite，不声明迁移兼容）。
- **新能力范围**：`requirements.situation.read` 与 `req050Perception` 仅在配置 `req050DatabasePath` 的受管运行时可用；未接入旧 `requirements.read` 返回形状，未扩展 #61/#62/#65 Context 图/Snapshot/Delta observation 到新 Situation DTO（`observe(requirements.situation.read)` 不支持）；无 UI/展示、分页、订阅推送或跨视图已读；Situation 每次从 store 已提交授权快照读取，未新增缓存。
- **授权模型边界与重授权观察**：合成分区只建模单一授权主体 `A`（每分区初始 gen1）；`revoke/grant` 是受信管理入口，按分区旋转 generation/accessEpoch 并重置该分区基线（若未来用管理员 grant 给其他 subject 会重置同分区进度）；未实现多主体矩阵/角色层级/真实外部授权源。撤权后历史事实/事件/回执保留（不可读）；重授新 baseline 前若读取，Context/Perception 可能基于保留的历史已验证失败事实返回 `outcome='failed', known=true, coverage='unknown'`，已明确 `known` 仅指历史事实、不代表当前代际完整覆盖；撤权期间及重启后未授权方仍 `unavailable`；新基线 partial 后覆盖变 partial。若未来要求重授后隐藏旧事实，需另立设计决定。
- **通知语义**：`source_notification` 只是合成失败告警台账，不是真实推送传输；live/backfill 分类由受信调用方传入命令 `mode`，store 只能保证该契约下 backfill 不插入、live 新失败一次，防不了拥有可信写入口的恶意调用方把历史伪装为 live（与 #49 受信调用方提供已读页同一信任边界）；未建模 at-least-once 推送重试/接收回执/撤回已发送。
- **需求源语义**：需求完整 unit 仍按 #49 合成可信两页一致模型（`req-c1`/`req-c2` 由 terminalCursor 证明），仅用于对照双源隔离；不是真实需求平台一致性证明。`updated_seq` 仅保留最近一次产生业务改期事件的事件序号，knowledge refresh 仍刷新 `source_version/observed_at`。
- **分页/读单元边界**：分页校验假设受信调用方已在内存拿到有限页数组；未做传输层流式限页/内存/超时/预算强制，也未设全局最大页数常量（合成源固定两页）；`sourceVersion` 为正整数；未接真实平台复杂语义/时钟/调度。
- **故障/持久性**：已测外部 `SQLITE_BUSY` 回滚重试、冲突整体回滚、关闭重开与授权/回执持久化；未做真实掉电/进程崩溃/WAL 损坏/磁盘满容量注入（新 store 未跑类似 #49 `PRAGMA max_page_count` 容量测试），未测多连接并发写竞争/长跑/性能 SLA；所有时间为合成固定字面值。
- **工程与治理**：未更新权威架构/契约正文（仅 packages/contracts 与报告新增加法类型/实现），未修改根配置/CI/锁文件/依赖；新 `./sources` 导出打包由架构检查覆盖，CI/PR 门禁需整合入口复核。**F1–F5 为实施者自测关闭证据，尚未独立复核；本报告不声称独立 PASS、阶段或产品验收。**

## 独立复核与下一步建议

- 候选状态：**第一轮复核整改候选（待 lead 更新评审工作区并安排独立复核；非自签 PASS）**。独立复核建议绑定 base `4a283de…` 与功能/测试 head `23ce421…`（或含本报告的最终 head），重点复核：F1 所有部署读取（status=ok 两页齐全、混合未批准组、重复读取）只 partial/父游标不变/无 lastCompleteAt/Context/Perception 永不 complete；F2 重授后旧回执/旧命令在当前 gen3 均 stale-generation 且 `receipt()` 不返回旧游标；F3 重放 own outcome/coverage/cursor；F4 updated_seq 保留；F5 非末页/status=ok 终端证据畸形零写入；以及重授后保留历史事实观察语义与 F1 一致性、撤权不可见性。
- 若复核要求返工，仍在本任务/本分支继续整改；推送/PR/合流由 lead 执行，本实施者不操作 GitHub 写接口、不自行领取下一项。
