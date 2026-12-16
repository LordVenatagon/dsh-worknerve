# WorkNerve #70 · M3 跨视图同步精确已读并保留持续风险 · 实施与验证报告

## 任务、授权、基准与候选状态

- 任务：`WN-M3-SEEN-SURFACES` / [#70](https://github.com/LordVenatagon/dsh-worknerve/issues/70)，父目标 [#2 需求工作台](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。Intake：issue #70 comment 7729531426；attempt `m3-seen-surfaces-01`。
- 执行身份：协调者 `lead` 委派的单一实施写入会话 `seen-surfaces-implementer`。未创建子 Agent，未调用 GitHub 写接口，未 push/建 PR/合并，未改动主工作树、其他 worktree/分支或 main。
- 隔离工作区：`D:\itemPerson\dsh-worknerve-wt\m3-seen-surfaces`；分支 `codex/m3-seen-surfaces`。基准 `main` = `b0846fe01b72276390a6033b9a427f2a1d0b453e`（#68/PR #94、#67/#66/#49 已合流，工作区 clean）。
- 本地分步提交（均在 base 之上，无 rebase/reset/强推）：
  - `fadcfe8bd1eb41879034cfea961265889db8073f` `feat(m3): persist precise personal seen records in R-101 owner (#70)`：公共观察/命令/回执契约、R-101 同库个人观察 owner、能力与受管入口接线。
  - `0697baab915f3a7eb3a61634361c80ecbe4648c6` `test(m3): cover dual-view seen sync, receipts, late E1/E2 and revocation (#70)`：合成 fixture、4 个集成用例、4 个真实浏览器用例、新合成页面/bridge。
  - `1a7686999afdcc0db78b963f3e5f0b86cc1b35d5` `docs(m3): report cross-view precise seen and persistent risk verification (#70)`：首版报告提交；即第一轮独立复核绑定 head（Draft PR [#95](https://github.com/LordVenatagon/dsh-worknerve/pull/95)）。
  - `685f0f2c5e62a457ac980b535575053989b2a74d` `fix(m3): bind seen to evidence version and persist alias commands (#70 SEEN-R1/R2)`：第一轮复核生产整改（版本化 seen 身份与历史、already-seen 别名命令持久指纹与回执解析、observations 旧 view 永久 fence）。
  - `9441b2923325b116e3fc5c37615450b991fc5a27` `test(m3): cover versioned seen, durable already-seen aliases, migration and per-view fence (#70 SEEN-R1/R2)`：S4/S2 回归、旧临时表升级回归、旧 ViewClient fence 回归（集成 4→8 例）。
  - 本整改报告为文档提交；功能/测试 head 为 `9441b29`，整改候选最终 HEAD 为该报告提交的完整 SHA（见交付回执）。
- 状态：**review-ready / 第一轮整改候选**。第一轮独立复核结论 `NEEDS_REVISION`（SEEN-R1 High 阻断、SEEN-R2 Medium；正向路径/集成 387/387、Playwright 10/10、架构等已确认通过）。本报告记录逐项整改与实施者自测证据，**不签发独立 PASS、M3 阶段验收或产品验收**；整改后的独立复核待 lead 更新评审工作区后由未参与实施的新上下文执行。
- 仅公开合成数据、临时 SQLite、真实本地 runtime/React 浏览器 harness；未接触真实企业平台/凭据/私有数据、真实 Agent、真实外发提醒/不可逆投递、真实 DSH 宿主接入、#10 封存域或冻结 Atlas 原件；未新增依赖、未改锁文件/根配置/CI。

## 第一轮独立复核与整改（SEEN-R1/R2、非阻断观察）

复核绑定：base `b0846fe01b72276390a6033b9a427f2a1d0b453e` / head `1a7686999afdcc0db78b963f3e5f0b86cc1b35d5`；Draft PR #95。复核确认真实 Chrome 只读/折叠/展开/SSE 刷新发往 seen POST=0、显式点击 1 次 POST 同步、响应丢失同命令查回执/重放、迟到 E1 不吞 E2、风险投影/canonical deepEqual、撤权/重授权新代次等正向路径通过；发现以下问题并给出反例 S4/S2。本轮只在同任务/分支/worktree 整改，不 push/改 GitHub。

### SEEN-R1 [High · 已整改] seen 身份未包含 evidenceVersion

- **根因**：首版 `personal_seen` 主键 `(subject, auth_generation, requirement_id, observation_id)` 缺 `evidence_version`；`readPersonal` 的 `seenByEvent` 仅按 observationId 匹配；`already-seen` 仅按 observationId 查已读行。同事件内容版本变化后旧确认误标新版本已读，且新版本无法重新确认（S4）。
- **整改（`685f0f2`）**：
  - `personal_seen` 主键改为 `(subject, auth_generation, requirement_id, observation_id, evidence_version)`；`readPersonal` 仅在存储 `evidence_version === 当前计算 evidenceVersion` 时报告 `seen/seenAt`，不同版本不继承旧已读、`seenCount/unseenCount` 按当前版本计。
  - `already-seen` 只匹配同事件**同版本**的已确认记录；旧版本记录保留为历史，不删除、不覆盖。同命令旧回执重放仅返回原回执、不确认新版本；用已被取代的旧版本新命令提交返回 `stale-version`。
  - **临时库升级**：seed 在 `CREATE TABLE IF NOT EXISTS` 后检查 `PRAGMA table_info(personal_seen)` 主键；若为第一版四列键，则在 seed 事务内 `ALTER TABLE ... RENAME` → 创建新五列键表 → 复制全部旧行（保留原 `evidence_version/seen_at/command/token/receipt_digest`）→ 删除旧表。新临时库直接创建五列键；无降级；旧库回执表未改列，旧已读行按其记录的版本继续生效/失效。仅针对本切片合成临时库；真实部署迁移不在本切片宣称范围。
- **S4 实跑证据（合成临时库；新增集成用例 `SEEN-R1 S4`）**：确认 E1 v1（`ev1:8c49f4cae6541636`）→ `ok, replayed:false`。无公共更正命令，测试用独立 SQLite 连接直接 `UPDATE reschedule_time SET occurred_at='2026-12-15T02:35:00Z'` 模拟未来内容更正 → 重读同一 `eventId=r101:R-101:reschedule:1`、新版本 `ev1:0fa52561296aedad`（occurredAt `2026-12-15T02:35:00Z`），投影 `seen:false`、无 `seenAt`、`seenCount:0/unseenCount:1`，旧 v1 行仍在库中。旧命令重放只返回 v1 原回执 `replayed:true`，投影仍未见；用 v1 新命令 → `stale-version`；用旧命令改 digest 确认 v2 → `conflict`。新命令 `probe-s4-v2` + 新 handle + 新版本显式确认 → `ok, replayed:false`，新 receiptId ≠ 旧、seenAt 新时间；投影 v2 `seen:true`；`personal_seen` 恰两条按版本排序：`[v2 'ev1:0fa5…', 'probe-s4-v2']` 与 `[v1 'ev1:8c49…', 'probe-s4-v1']`；两回执各自可查；再次提交旧 v1 版本 → `stale-version`。旧临时表升级用例也复跑：迁移后 v1 仍有效→改内容后未见→新确认后两行保留。

### SEEN-R2 [Medium · 已整改] already-seen 别名命令未持久绑定

- **根因**：首版 `already-seen` 直接返回原回执，未记录 `(subject, command)` 处理结果；`seenReceipt` 只查主回执表，别名命令查询 `not-found`；同一别名 command 之后可改 digest/事件用于新确认（S2）。
- **整改（`685f0f2`）**：新增 STRICT 表 `personal_seen_command_alias(subject, command, digest, requirement_id, observation_id, evidence_version, auth_generation, seen_at, original_receipt_id REFERENCES personal_seen_receipt(receipt_id), PRIMARY KEY(subject, command))`。对 `already-seen` 结果在同一 `BEGIN IMMEDIATE` 事务内持久记录该命令的完整处理指纹（digest、requirement、observation、evidenceVersion、generation、规范化 at）及原回执引用，再返回原确认回执。后续同 `(subject,command)`：主回执/别名回执都先于任何新确认检查；指纹完全一致 → 幂等返回原结果（主命令 `ok replayed:true`，别名 `already-seen` 原回执）；异指纹 → `conflict` 零写入（即使 handle 合法、目标是未见的新事件/当前版本）。`seenReceipt` 先查主回执，再查别名并解析到原确认回执（`ok` 原 receiptId/command/版本/seenAt），不再 `not-found`；回执查询仍需当前 grant。
- **S2 实跑证据（新增集成用例 `SEEN-R2 S2`）**：E1 由 `probe-s2-late-e1` 确认 → ok；新命令 `probe-s2-alias`/digest `alias-digest-1` 对 E1 → `{status:'already-seen', receipt:原回执}`；`seenReceipt('probe-s2-alias')` → `{status:'ok', receipt:原回执}`；seen/receipt/alias 行数 1/1/1。同命令同载荷重放 → 同 `already-seen` 原回执，仍 1/1/1。同一 `probe-s2-alias` 改 digest `alias-digest-CHANGED` 指向未见 E2、使用新 handle 与 E2 当前版本 → `{status:'conflict'}`；改 at/改 digest 同样 `conflict`；E2 仍未见、seen/receipt/alias 仍 1/1/1、别名回执查询仍返回原 E1 回执。随后用全新命令 `probe-s2-e2` 显式确认 E2 → `ok replayed:false` 新 receiptId，seen/receipt/alias 变为 2/2/1；再次复用别名命令确认 E2 仍 `conflict`，别名回执仍解析到原 E1 回执。响应丢失后按别名命令查回执可取得原确认回执。

### 非阻断观察处置

- **旧 ViewClient observations 句柄永久 fence（已低成本整改）**：首版 `observations` 解析器在撤权后旧 view 查询 `unavailable`，但重授权 gen3 后同一旧 view 对象可读到新基线。现 `685f0f2` 在 `openView` 创建时记录 `store.personalGeneration(subject)`，每次 observations 读取复验当前 generation/grant/可选外部 access；一旦观察撤权、未授权、generation 不一致或异常，旧 view 永久 fence，之后即使重授权也永远 `unavailable`；重授权后必须 `openView` 新 view 读取新代次基线（旧 seen/token 不继承）。新增集成用例验证：撤权期间查过的旧 handle、撤权前打开但从未查询的旧 handle、撤权期间打开的 handle，在 gen3 重授权后均 `unavailable`；新 view 读 gen3 `seen:false`，旧 view 的 token 提交 `stale-handle`，新 view 显式确认成功而旧 view 仍不可见。浏览器 UI 原有 revoked 清屏/禁用与 reload 新基线行为保持；既有 #68 时间轴行为未改。
- **evidenceVersion 非加密散列**：`ev1` 为自写 64 位 FNV 风格非加密内容哈希，合成切片可用于绑定展示/检测版本变化；**不构成对抗性完整性边界**，未来若防恶意碰撞/真实接入需换抗碰撞摘要（如 SHA-256）并评估长度/版本契约。
- **披露残余（后续更新）**：handle 生命周期已由 [#70 残余：WN-M3-SEEN-LIFECYCLE](WN-M3-SEEN-LIFECYCLE.md) 在同一 owner 内完成有界硬化（`PERSONAL_VIEW_HANDLE_LIMIT=64` 每主体当前代次活跃上限、revoked/旧代/未授权行及时清理、失败回滚；内部资源防护界，非 SLA/非时间 TTL）。仍保留的残余：alias/回执行随新命令增长且无 TTL/清理策略（未设计故不动）、SSE 合成失效帧、重授权不继承旧代次 seen、旧代次回执历史语义、新待办为派生表达等由复核裁定可接受为合成切片边界，本报告继续保留其触发条件与未测范围。

## 现有 #49/#67/#68 复用、实际缺口与设计选择

- **#49 已有能力**：`packages/worknerve/src/infrastructure/r101-store.ts` 的 R-101 SQLite owner 已提供授权读取、两页 read unit、原子改期、receipt/journal、撤权与 #68 发生时刻读取。检查源码后确认：**#49 没有个人 `seen` 记录、稳定改期事件公开身份或 seen 命令/回执**；其“精确查看”是授权主体对 R-101 的精确读取与持久事务，不能假称已有个人已读。
- **本次缺口补齐**：在同一 R-101 SQLite owner 中**加法**新增个人观察表与命令，不建立第二事实/风险权威；canonical `fact/evidence/event/receipt/journal` 与既有 #49 改期/read-unit/Delta 语义不变。`#67` 持续风险继续由 REQ-050 owner 的 `risk_episode/risk_due/risk_intent` 与既有 `perception.risk.read` 投影提供，**未修改风险判定/恢复/候选策略**；`#68` 时间轴投影与既有页面保持原样。
- **实际生产入口到两个消费视图**：
  - 新能力 `perception.observations.read`：受信 `composition` 绑定 `openView(subject)` 的可信主体、当前 runtime generation 与 store 当前 grant，读取该主体自己的持久 seen 状态；未授权/未知/撤权统一 `unavailable`，分页字段拒绝 `invalid-request`。返回仅含稳定 `eventId`、`evidenceVersion`、改期 prior/next/occurredAt、本人 `seen/seenAt`、`authGeneration` 与不透明 `viewToken`，不含其他主体、调度令牌或原始存储。
  - 新合成页面 `tests/harness/browser/seen.html` + `seen.tsx` 是真实 React UI：**需求列表视图**与**需求详情视图**各自通过真实 Vite bridge 调用真实受管 runtime `runtime.openView(subject).query({capability:'workbench.timeline.read', ...})`、`{capability:'perception.observations.read', requirementId:'R-101'}` 与 `{capability:'perception.risk.read', requirementId:'REQ-050'}`；显式按钮调用真实 `runtime.r101().markSeen(...)`，回执/查询调用真实 `runtime.r101().seenReceipt(...)`。bridge 不是注入 fixture ports，而是 `createManagedBackendRuntime({r101DatabasePath, req050DatabasePath})` 打开的临时 SQLite（真实 #49/#66/#67 store 分支）。
  - 既有时间轴页面/bridge/fixture 与 6 个旧浏览器用例保持通过；新页面使用独立 `/seen.html` 与 `/fixture/personal/*` 合成端点，不混入旧 fixture。

## 个人观察与命令语义（本次新增、加法契约）

- **稳定事件身份**：R-101 改期事件 `eventId = r101:R-101:reschedule:<event.seq>`（来自 #49 `event` 表 canonical seq，不含 UI 位置、标签、数组下标、auth epoch 或时间戳）。E1/E2 身份独立。
- **展示证据版本**：`evidenceVersion = ev1:<16hex>`，对 `['r101-evidence/v1', eventId, prior, next, occurredAt??null]` 计算内容哈希；后续 E2 到达不改变 E1 版本；错误/篡改版本被拒绝 `stale-version` 且零写入。当前切片仍无公共内容更正写入命令，但整改回归已用临时库直接修改同事件 `reschedule_time.occurred_at` 模拟未来更正（S4）：旧版本确认不再使新版本当前已读，新版本须新显式确认，旧版本记录保留为历史（详见上节）。哈希为非加密 64 位合成绑定，不作对抗性完整性声明。
- **显式命令** `markSeen`：必须携带可信 `subject`、`command`、`digest`、`handle`（读数返回的 `viewToken`）、`requirementId`、`observationId`、`evidenceVersion`、`at`（带 offset/Z 的 instant，规范化为 UTC）。owner 在同一 `BEGIN IMMEDIATE` 事务内校验：当前 grant → handle 属于该 subject、未撤销、authGeneration 等于当前代次 → 同 `(subject,command)` 已有主回执或别名处理记录时，digest/主体/需求/事件/版本/授权代次/时间完全一致才幂等重放（主回执返回 `ok replayed:true`，别名返回 `already-seen` 原回执），不一致即 `conflict` → 事件存在且 evidenceVersion 等于当前内容版本 → 仅当同事件**同 evidenceVersion** 已确认时返回 `already-seen` 原回执并持久记录本次命令别名指纹；否则写入一条 `personal_seen`（主键含 `evidence_version`）与一条 `personal_seen_receipt`。新版本/新事件确认不重复确认旧版本，也不吞其他事件。
- **结果码**：`ok{replayed}`、`already-seen{receipt}`、`unavailable`（未授权/未知事件/撤权）、`stale-handle`（旧/撤销/跨主体/伪造 handle）、`stale-version`、`conflict`（同命令异 digest/payload/旧代次回执/已记录别名指纹不符）、`invalid`。所有拒绝零写入；回执查询 `seenReceipt` 先校验当前 grant，未授权 `unavailable`；主命令或已持久化的 `already-seen` 别名命令均返回原确认回执，无记录才 `not-found`。
- **个人状态与授权代次**：`personal_subject(subject, auth_generation)`、`personal_view_handle(handle_id, subject, auth_generation, revoked)`、`personal_seen(subject, auth_generation, requirement_id, observation_id, evidence_version, seen_at, command, token, receipt_digest)`（主键 `(subject, auth_generation, requirement_id, observation_id, evidence_version)`）、`personal_seen_receipt(subject, command, digest, receipt_id, requirement_id, observation_id, evidence_version, auth_generation, seen_at)`、`personal_seen_command_alias(subject, command, digest, requirement_id, observation_id, evidence_version, auth_generation, seen_at, original_receipt_id)`。读取只签发不透明 handle（不改 seen/回执）。`r101().revoke(subject)` 在同一事务删 grant、递增个人授权代次、永久撤销该主体旧 handle（并保留 #49 既有 contextRevision 行为）；重授权 `r101().grant(subject)` 分配新代次。**撤权后旧 handle/旧命令/旧回执查询被拒；重授权/新基线只读取当前代次，旧代次 seen 仅保留为历史审计、不回放为当前已读；新代次必须新的显式确认。** 受管 `openView` 的 observations 视图还绑定打开时授权代次：旧 ViewClient 对象在撤权/重授权后永久 `unavailable`，必须打开新 view 读取新基线。
- **独立维度**：`seen` 只写个人观察表；不修改 canonical facts/events/receipts、不解除持续风险、不消费风险候选/due。UI 的“新待办（未读事件跟进）”由当前未读事件派生，“新待办候选（持续风险提醒）”来自 #67 `notificationCandidates`（pending）；本切片**未新建独立 todo 领域实体**，不将风险候选误称已送达通知，也不宣称已读清除任何风险或候选。
- **读取/渲染/传输不标已读**：`readPersonal`、时间轴/风险查询、SSE 失效帧触发的后台重取、UI 折叠/展开计数均不调用 `markSeen`；只有用户显式点击“标记已查看”才产生命令。

## 原验收与反例证据（实施者自测）

命令入口：集成 `tests/integration/seen-surfaces.test.mjs`；浏览器 `tests/browser/seen.spec.ts`（真实 Chrome headless，360×760）。独立预期直接写在测试断言中，不读取生产输出生成期望。

### 1. 双视图同步、持久记录、响应丢失与重启（集成用例 1；浏览器用例 1、3）

- A 授权（gen1）的列表/detail 两次读取得到不同不透明 handle，但均显示 E1 `seen:false`、`seenCount:0/unseenCount:1`；重复读取/风险/时间轴查询后 `personal_seen=0`、`personal_seen_receipt=0`。
- 在列表显式 `markSeen(seen-e1-list)` 一次：`ok/replayed:false`，回执含 E1 身份/版本、subject A、authGeneration 1、seenAt 规范化 UTC、UUID receiptId；随后详情重取（新 handle）E1 `seen:true` 同一 seenAt；数据库恰 1 条 seen + 1 条回执。风险投影与 canonical `fact/event/receipt` 前后逐项相等。
- 响应丢失：`seenReceipt({subject:'A',command:'seen-e1-list'})` 与同命令 `markSeen` 重放返回同一回执；`replayed:true`；数据库仍 1+1。不同新命令确认同一已见事件返回 `already-seen` 原回执，仍 1+1。
- 关闭 runtime 再在同 SQLite 文件重开：A 的 E1 仍已读且同 seenAt，回执可查；风险投影与 canonical 事实前后 deepEqual；B 的 E1 仍未见且无 B 的 seen 行。
- 浏览器用例 1：列表/详情读到 E1 未读；折叠→展开计数后仍未见；控制帧后 `frame-status` 计数增长仍未见、无回执；列表点击“标记已查看”后详情无需再点即显示已查看、同一回执（直接确认（列表）、事件/版本/代次 1）；风险仍 `DEP-7 / true / active / eligible / 候选 1 pending / immediate-failure`；`page.reload()` 后两视图仍已读；控制 `restart` 在同 SQLite 重启 runtime 后再次读取两视图仍已读、风险仍活跃。
- 浏览器用例 3（响应丢失）：`page.route` 用 `route.fetch()` 让服务器真实提交后 `route.abort()` 丢响应；UI 显示“响应丢失/待核实命令”，两视图仍显示上一授权快照未读、无回执显示；点击“按同一命令查回执”用原 command 查得持久回执并确认、两视图同步已读、回执命令与原 pending 相同、无第二次确认；再以同 command+digest 经真实 bridge POST 重放返回 `replayed:true` 且 receiptId 相同；reload 后仍已读且风险不变。

### 2. 迟到 E1 不吞 E2、不清风险/新待办、另一主体不变（集成用例 2；浏览器用例 2）

- 初始仅 E1，两视图均未见、无 seen/回执行；E2 作为第二次真实改期提交到达。新投影两条事件均未见，E1 版本与到达前相同，E2 版本不同；用 E1 版本确认 E2 返回 `stale-version` 且零写入。
- **迟到 E1 确认**使用 E2 到达前列表视图签发的旧 handle（同授权代次仍有效）：`markSeen` 对 E1 当前版本成功，回执只绑定 E1；随后投影 E1 seen、E2 unseen（无 `seenAt` 字段），1 seen + 1 回执。同命令响应丢失重放 `replayed:true` 返回原回执、仍只 E1、仍 1+1。
- 风险投影在迟到确认前后 deepEqual：`DEP-7 signal.truth='true'`、`episode.status='active'`、`attention.eligibility='eligible'`、`notificationCandidates` 1 条 pending 同 intentKey/原因 `immediate-failure`、版本哈希相同；浏览器中 detail/list 风险面板仍显示 active/eligible/pending。
- 另一主体 B：授权 B 后在 E1 确认前/后均 E1、E2 未见、`seenCount:0/unseenCount:2`、无 B seen 行；A 的 seen 未改变 B 或共享事件/回执。浏览器用例 2 切到用户 B 读到两事件均未读、跟进 2、无回执命令。
- 浏览器用例 2：A 仅渲染列表(E1)→发布 E2（收到失效帧刷新，两条均未读、新待办跟进 2、风险活跃）→读详情→在列表显式确认 E1→E1 已读、E2 仍未读；E2 仍在列表/详情“新待办（未读事件跟进）”1 条中；风险仍 `DEP-7 true/active/eligible` 且 pending 候选 1 条不变。

### 3. 撤权拒绝旧视图、旧令牌失效、重授权不重播旧已读（集成用例 3；浏览器用例 4）

- A gen1 显式确认 E1 成功；`r101().revoke('A')` 后：`observations` 读取 `unavailable`；旧 handle 发新命令 `unavailable`；同旧命令重放 `unavailable`；`seenReceipt` `unavailable`；seen 历史行仍 1 条。风险 owner（独立 REQ-050 store）投影不变。
- `grant('A')` 后 `authGeneration=3`（gen1→revoke gen2→regrant gen3）；新基线 E1 `seen:false`、`seenCount:0`；旧 gen1 seen 行只保留为历史；旧 handle 提交返回 `stale-handle`；用新 handle 重放旧命令 `seen-gen1` 返回 `conflict`（不把旧回执套用到新代次）；历史回执查询仍只标记 authGeneration 1 且不改变当前代次。新命令 `seen-gen3` 显式确认成功、新 UUID 回执/新 seen 行（gen3），旧 gen1 行仍保留；风险 deepEqual 不变。
- 浏览器用例 4：确认后 `revoke` SSE 立即清屏、显示撤销 alert、禁用读取、清除回执；经 bridge 重放旧命令 `unavailable`、查旧回执 `unavailable`；`grant` 后旧页面仍保持 fenced/disabled（不复活旧句柄）；reload 打开新基线显示 E1 未读、授权代次 3、无回执命令、风险仍活跃；在详情重新显式点击后回执代次 3、receiptId 与 gen1 不同、两视图同步已读、风险仍不变。

### 4. 可信绑定与幂等冲突（集成用例 4）

- 空 subject/handle、非 Z/offset 时间 `invalid`；错误 requirement/未知事件 `unavailable`；伪造/跨主体/未授权 handle `stale-handle`；未授权主体 C 读取/提交/查回执均 `unavailable`；全部零写入。
- 错 evidenceVersion `stale-version` 且无回执；同命令改 digest/evidenceVersion/observationId/at/handle 均 `conflict` 或 `stale-handle` 且原回执不变；已确认后 1 seen + 1 回执；分页/续页字段 `invalid-request`、未知能力 `unsupported`；B 的记录不受 A 影响。

## 实际验证命令与结果

环境：Windows 11 x64，Node `v26.15.0`，SQLite `node:sqlite`，Chrome headless（Playwright channel chrome，360×760），Vite。`pnpm` PowerShell shim 在本机仍输出为空/不可用（与既有报告一致），使用等价直接入口 `node`/`node_modules/.bin/vitest.cmd`；Playwright 配置的 `webServer` 命令 `pnpm exec vite ...` 通过 Windows `pnpm.cmd` 实际启动成功。以下均为最终生产源码/恢复变异后重建并实跑：

| 命令 | 结果 |
| --- | --- |
| `node ./node_modules/typescript-native/bin/tsc -p tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | PASS，exit 0，4 项目（contracts/presentation/core/dsh-plugin） |
| `node scripts/check-architecture.mjs` | PASS，exit 0；Source graph 42 modules / 106 declared edges；10 bundle 检查通过 |
| `node --test tests/architecture/*.test.mjs` | PASS，36/36，exit 0 |
| `node --test tests/integration/seen-surfaces.test.mjs` | PASS，**8/8**，exit 0（首版 4 例 + 整改新增 S4/S2/迁移/per-view fence 4 例） |
| `node --test tests/integration/*.test.mjs` | PASS，**391/391**，exit 0（既有 383 + 新增 8） |
| `node --test tests/integration/timeline.test.mjs tests/integration/risk-episode.test.mjs` | 包含在全量 391/391 内通过（回归 #67/#68 语义与契约） |
| `node_modules/.bin/vitest.cmd run tests/foundation` | PASS，2 文件 / 18 例，exit 0 |
| `node --test scripts/tests/*.test.mjs` | PASS，49/49，exit 0 |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | PASS，8/8，exit 0 |
| `node node_modules/@playwright/test/cli.js test --config tests/browser/playwright.config.ts tests/browser/seen.spec.ts` | PASS，4/4（7.9s），exit 0（整改后重跑；浏览器用例数未变） |
| `node node_modules/@playwright/test/cli.js test --config tests/browser/playwright.config.ts` | PASS，10/10（foundation 1 + seen 4 + timeline 5），exit 0 |
| `git diff --check` | PASS，exit 0 |

### 变异敏感性（test-only 局部生产变异，已恢复；不部署）

| 变异 | 实际结果（`node --test tests/integration/seen-surfaces.test.mjs`） |
| --- | --- |
| M1 去掉 markSeen 对 handle subject/revoked/authGeneration 的校验（仅保留 handle 存在） | **FAIL**：pass=2 fail=2；跨主体/旧 handle/重授权旧令牌反例被检出 |
| M2 去掉 evidenceVersion 当前内容版本校验（`false &&`） | **FAIL**：pass=2 fail=2；迟到 E1 错用 E1 版本确认 E2 与篡改版本反例被检出 |
| M3 readPersonal 把所有事件报告为 `seen:true`（吞掉未读/E2） | **FAIL**：pass=0 fail=4；未见/迟到 E1 不吞 E2 等投影断言被检出 |
| M1–M3 为第一轮首版 4 例时的实跑记录；本轮整改后新增以下定向变异（8 例回归） |  |
| M4（SEEN-R1）readPersonal 按 eventId 忽略 evidenceVersion 匹配旧 seen | **FAIL**：pass=6 fail=2；S4 版本变化后旧确认误标当前版本被检出 |
| M5（SEEN-R2）already-seen 分支不持久化别名命令指纹 | **FAIL**：pass=7 fail=1；S2 别名复用异载荷/回执查询被检出 |
| M6（SEEN-R2）seenReceipt 不解析别名命令回执 | **FAIL**：pass=7 fail=1；别名命令回执 `not-found` 被检出 |
| 恢复源码备份并重建（整改后） | **PASS**：8/8；`git status --short` clean；最终报告仅新增文档提交 |

## 已知缺口、未测（Not Run）与残余限制

- **独立复核/验收**：未由实施者自签 PASS；独立复核与合流/CI 回执由 lead/整合入口记录。真实 DSH 宿主、原生 slot/调用者认证/IPC、真实 Agent、真实外发通知渠道、企业接入/凭据/私有数据、发布部署均未接入且 Not Run；浏览器 harness 仅为合成验收，不当作宿主验收。
- **风险范围**：消费 #67 既有投影与候选，不修改风险策略/恢复/到期语义；“候选 pending”只代表本地工作台候选，不是已送达或外部提醒；`seen` 不清候选/风险。未新增独立 todo owner（“新待办”是本切片对未读新事件 E2 跟进项 + #67 pending 候选的合成表达）。
- **证据版本变化路径**：当前切片仍无公共内容更正写入命令；S4 通过测试用独立 SQLite 连接直接修改临时 owner 库 `reschedule_time.occurred_at` 模拟未来更正，已验证旧 seen 不作当前已读、新版本重新确认、旧版本记录保留；未验证真实来源更正链路、迁移/回滚或跨版本并发。`ev1` 为自写 64 位 FNV 风格非加密哈希，仅合成绑定；未来对抗性完整性边界须换抗碰撞摘要并另行评审。旧临时库升级仅覆盖本切片第一版四列主键 `personal_seen` 的合成临时库（seed 内原地升级、无降级、无真实部署迁移声明）；旧候选从未持久化别名命令，别名表为新增，无需回填。
- **授权代次策略**：选择同一主体重授权时新代次基线不继承旧代次 seen 为当前已读（旧记录留历史）；若未来产品决定同主体重授权应保留旧已读，需要单独设计/授权变更。旧代次主回执/别名历史查询对当前授权主体仍返回历史记录（带旧 authGeneration/原 receiptId），但不能重放为当前代次确认；当前代次的 `already-seen` 别名命令也可经 `seenReceipt` 查到原确认回执，且其处理指纹永久绑定。
- **句柄生命周期与旧 view（后续更新）**：后续 [WN-M3-SEEN-LIFECYCLE](WN-M3-SEEN-LIFECYCLE.md) 已在同一 R-101 owner 内增加 `PERSONAL_VIEW_HANDLE_LIMIT=64` 每主体当前代次活跃句柄上限与 GC（读/命令/撤权/重授权/恢复 fence/重启自然事务中清理 revoked、旧代次、未授权行并按 rowid 淘汰最旧活跃句柄；缺失行仍 `stale-handle`；不删 seen/receipt/alias/canonical 历史；失败整体回滚），仍无时间 TTL、alias 行无清理/上限、未设跨主体共享全局上限。受管 observations `openView` 绑定打开时代次，撤权/重授权后旧 ViewClient 永久 `unavailable`，需打开新 view。多进程/多连接并发、崩溃/断电、SQLite BUSY/IO/磁盘满故障注入、真实 IPC 取消/重连未验证；单写入者 `BEGIN IMMEDIATE` 同步事务内完成授权/版本/回执检查与写入。
- **浏览器通道**：新页面使用合成 SSE 失效帧触发重新授权读取，不是 #64/#65/#68 真实后端 push/Delta 接线；`page.reload` 与 runtime `restart` 证明持久化恢复，不等同真实宿主/设备重启或断电。新页面为 dev-server harness 页面；`build:browser` 既有配置是否纳入多入口页面未改/未验证。
- **性能/规模**：仅合成 REQ-050 R-101 单需求与少量事件/风险样例；未验证 500 行/分页续页/大量句柄/长会话资源与动效；不改变既有 P2 门槛或签发阶段验收。

## 下一步建议

1. lead 将整改候选（含 `685f0f2`/`9441b29` 与本报告提交）更新到评审工作区，交未参与实施的独立上下文复核；除首轮重点外，重点复跑 SEEN-R1 S4（内容版本变化/旧版本历史/新版本重确认）、SEEN-R2 S2（别名命令同指纹幂等、异指纹冲突、`seenReceipt` 返回原回执）、旧临时库升级、旧 ViewClient 永久 fence。
2. 若独立复核要求返工，仍在 `codex/m3-seen-surfaces` 及同工作树继续（须在 Asia/Singapore 20:00 前并留收尾时间）；不自行合流或启动下一阶段。
3. 后续真实接入时再评估：同主体跨代次 seen 产品策略、handle 清理/上限、真实宿主 push/权限失效通道、真实内容更正与版本演进、故障/并发/性能证据。
