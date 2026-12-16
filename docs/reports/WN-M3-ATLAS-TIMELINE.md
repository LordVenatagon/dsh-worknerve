# WorkNerve #68 · M3 需求时间轴：下一节点、改期与依据 · 实施与验证报告

## 任务、授权、基准与候选状态

- 任务：`WN-M3-ATLAS-TIMELINE` / [#68](https://github.com/LordVenatagon/dsh-worknerve/issues/68)，父目标 [#2 需求工作台](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。Intake：[issue #68 comment 7728334648](https://github.com/LordVenatagon/dsh-worknerve/issues/68#issuecomment-7728334648)。草稿 PR：[LordVenatagon/dsh-worknerve#94](https://github.com/LordVenatagon/dsh-worknerve/pull/94)（Draft；本会话未 push/未改 PR）。
- 授权：[常设阶段接续 WN-STAGE-CONTINUE-20261215-r1](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7719924098) 与连续交付规则 PR #87；`#49`、`#61`（PR #86）、`#62`（PR #88）、`#64`、`#65`、`#66`（PR #92）、`#67`（PR #93）已合入基准。仅公开合成数据、真实本地 runtime/module 与合成浏览器 harness；未接真实企业平台/凭据、真实 DSH 宿主外发、发布部署、#10 封存域或冻结 Atlas 原件。
- 执行身份：协调者 `lead` 委派的单一实施写入会话 `atlas-timeline-implementer`；attempt `m3-atlas-timeline-01`；分支 `codex/m3-atlas-timeline`；隔离 worktree `D:\itemPerson\dsh-worknerve-wt\m3-atlas-timeline`。未创建子 Agent，未调用 GitHub 写接口。
- 起始基准：`main` = `20424af5a8b64cf6041f4df049e5bd18d1484d44`（工作区 clean）。
- 首版提交记录（保留历史，已被第一轮独立复核打回）：
  - `feat(m3): add authorized workbench timeline projection and R-101 occurrence instants (#68)`：公共契约、DD06 纯投影、R-101 发生时刻加法、composition/capability 授权接线、presentation 业务时区格式化与客户端导出。
  - `test(m3): cover timeline browser replay, authorization, unknown dates and viewport stability (#68)`：合成 fixture、首版 10 个集成用例、5 个新增浏览器用例、浏览器 harness 时间轴 UI/样式/合成桥。
  - `docs(m3): report timeline projection and browser verification (#68)`：首版报告（旧候选 head `c4ec02168b9535bee35e3c159a5f266bf9c4c968`）。
- 第一轮整改提交记录（同一分支/worktree；分步提交）：
  - `fix(m3): fence managed R-101 timeline with store authority and keep healthy quality (#68 F1-F3)`：修复 F1 受管默认 `mayRead=false` 误 fence、F2 completed 短路绕过授权、F3 requirement 根节点误判非法；`occurredAt` 重放不一致冲突。
  - `test(m3): cover managed default R-101 same-handle queries, revocation and quality (#68 F1-F3)`：补受管默认路径同句柄/未授权主体/真撤权/健康质量/未知 kind 反例回归，浏览器 app 改用 presentation 导出的业务时区格式化。
  - `docs(m3): record #68 first-round review remediation and boundary rulings`：本报告更新。
  - 最终候选 head = 包含本报告的 `codex/m3-atlas-timeline` 提交；精确 SHA 以交付回执和 `git rev-parse HEAD` 为准（未合入 main）。
- 状态：**review-ready / 第一轮整改候选**（第一轮独立复核 NEEDS_REVISION；本报告仅记录实施方整改与自测证据，**整改后的独立复验待未参与实施的新上下文执行；本报告不签发 PASS、M3 阶段验收或产品验收**）。

## 第一轮独立复核与整改（F1–F3，保留历史）

**第一轮独立复核（非实施者，绑定 base `20424af5a8b64cf6041f4df049e5bd18d1484d44` / 首版 head `c4ec02168b9535bee35e3c159a5f266bf9c4c968`）：NEEDS_REVISION（F1 High/Blocker、F2 High、F3 Medium）。** 复核确认注入 fixture/浏览器 6/6、集成 381/381、真实 Chrome 焦点/视口/撤权/迟到/范围隔离等正向路径通过，但独立探针经真实受管默认 backend `createManagedBackendRuntime({ r101DatabasePath })`（非 fixture ports）发现首版测试与浏览器桥未覆盖的缺陷。以下逐项整改：

| Finding | 首版缺陷/根因 | 本次整改（已实跑） | 回归证据 |
| --- | --- | --- | --- |
| **F1 High/Blocker** | `composition.ts` 时间轴 fence 复用本层 `mayRead`；默认受管无 `ports` 时该函数恒为 `() => false`。同一受管 `ViewClient` 句柄首次成功后 `timelineDelivered=['R-101']`，第二查询即被永久 fence：同句柄重复 requirement、active→completed 等返回 `unavailable`；真实 R-101 默认路径刷新/主动查询完成项被破坏。 | 新增受管权威 `managedTimelineAllowed()`：以 `store.contextReadable(subject,'R-101')`（加可选外部 `ports.access.mayRead`）为准；`timelineStillAllowed()` 在受管分支使用它，不再使用默认 false 的旧 `mayRead`。受管分支每次查询（含 completed/空集与投影后交付前）都复验；旧句柄在已交付范围真实失去许可时永久 fenced。注入分支仍按其 `mayRead` 语义。 | 新集成用例 `managed default R-101 same handle...`：同一 `a=runtime.openView('A')` 依次 active→completed→requirement→重复刷新（版本稳定）→真实改期后重取两次→再 active/completed，全部 `ok`；真 `r101().revoke('A')` 后同句柄 active/completed/requirement 与全新句柄全部 `unavailable`。可复现探针实际输出（见下）。 |
| **F2 High** | 受管 `completed` 分支在 `composition.ts` 中先于任何 subject/grant 检查短路返回 `ok complete` 空集；默认受管 B/Mallory 及撤权后 A 的 completed 均 `ok`，绕过授权、把撤权显示为“完整空集”。 | 受管分支在任何 scope 投影前先执行 `timelineStillAllowed()` + `managedTimelineAllowed()`；completed 不再短路跳过授权，且其质量改从已授权 `reader.query('R-101')` 的 `quality.coverage/limitations` 获取，不再硬编码 `complete`。未授权/未知/撤权主体统一 `unavailable`。 | 新用例断言 B、`Mallory` 的 active/completed/requirement 全部 `unavailable`；`revoke('A')` 后旧句柄与全新句柄 completed 均 `unavailable`；已授权 A 的 completed 仍 `ok` 空集 `complete`（质量来自受管 Context 权威）。探针实际输出见下。 |
| **F3 Medium** | 受管 `composition.ts` 把 Context 全部节点（含结构化根 `R-101` kind `requirement`）送入投影；`timeline.ts` 把所有非 `phase/milestone` kind 判 `invalid=true`。健康 R-101 初始 item 被误降为 `partial`/`invalid-source-record`（并带 `source-unknown` 来自 checkpoint unknown），改期后仍 `invalid-source-record`/聚合 `source-partial`。 | `timeline.ts` 显式忽略结构化 `kind:'requirement'` 根节点（不是生命周期节点、不判非法），仅将合法 `phase/milestone` 节点投影；未知 kind（如 `task`）、缺失 label、非法日期/时刻仍标 `invalid-source-record` 并降级。初始 checkpoint `unknown` 保留权威 `unknown`/`source-unknown`，不产生虚假 `invalid-source-record`/`source-partial`。 | 受管主用例新增断言：初始 item/aggregate `coverage:unknown, limitations:['source-unknown']`，不含 `invalid-source-record`/`source-partial`；两次真实改期后 item/aggregate `coverage:complete, limitations:[]`。新用例 `lifecycle projection ignores structured requirement root...` 验证 requirement 根被忽略、健康 complete；加入 kind `task` 时仍 `partial`/`invalid-source-record`。 |

**受管默认路径可复现探针实际输出（最终源码重建后实跑；无 fixture ports；`a=runtime.openView('A')` 全程同一句柄）：**

```text
same-handle active#1   {"status":"ok","scope":"active","coverage":"unknown","limitations":["source-unknown"],"items":[{"id":"R-101","quality":{"coverage":"unknown","limitations":["source-unknown"]},"original":"2026-12-18","current":"2026-12-18","changes":[]}]}
same-handle completed  {"status":"ok","scope":"completed","coverage":"complete","limitations":[],"items":[]}
same-handle target     {"status":"ok","scope":"requirement","coverage":"unknown","limitations":["source-unknown"],"items":[{"id":"R-101","quality":{"coverage":"unknown","limitations":["source-unknown"]},"original":"2026-12-18","current":"2026-12-18","changes":[]}]}
same-handle target refresh "ok"
B completed            {"status":"unavailable"}
Mallory completed      {"status":"unavailable"}
after reschedule#1     {"status":"ok","scope":"requirement","coverage":"complete","limitations":[],"items":[{"id":"R-101","quality":{"coverage":"complete","limitations":[]},"original":"2026-12-18","current":"2026-12-20","changes":[{"prior":"2026-12-18","next":"2026-12-20","occurredAt":"2026-12-15T02:30:00Z"}]}]}
after reschedule#2     {"status":"ok","scope":"requirement","coverage":"complete","limitations":[],"items":[{"id":"R-101","quality":{"coverage":"complete","limitations":[]},"original":"2026-12-18","current":"2026-12-22","changes":[{"prior":"2026-12-18","next":"2026-12-20","occurredAt":"2026-12-15T02:30:00Z"},{"prior":"2026-12-20","next":"2026-12-22","occurredAt":"2026-12-15T06:45:00Z"}]}]}
replay same occurredAt {"status":"ok","command":"probe-1","digest":"probe-d1","replayed":true}  # token 省略
replay different occurredAt {"status":"conflict"}
revoked old handle completed   {"status":"unavailable"}
revoked fresh handle completed {"status":"unavailable"}
```

**低风险观察整改：**

- `app.tsx` 不再复制 `formatInstant`；改为从 `@worknerve/dsh-plugin/client` 导入 presentation 导出的 `formatBusinessZonedTime`（Vite harness `fs.allow` 增加 `packages/dsh-plugin`/`packages/presentation` 只读根）；浏览器 6/6 重跑保持，实际 UI 输出与 presentation 单测一致。
- `r101-store.ts` 重放同一 `command`/`digest`/`date` 时新增校验已存 `reschedule_time.occurred_at`：`occurredAt` 不同或缺失（原记录有值）返回 `{status:'conflict'}`，不再静默 no-op；相同值仍 `replayed:true`；无发生时刻的旧收据重放保持兼容。

**已披露边界的复核裁定（写入本报告）：**

- **(a) 未接 #64 `observe()` / #65 `observeDelta()`**：可接受为合成切片后置，非独立阻断。本候选**不宣称**真实宿主 push/Delta 连续性；真实受管 R-101 的失效驱动（何时触发时间轴刷新/重取）仍未接线，列为残余；浏览器 harness 仅使用合成 SSE 失效提示→重新授权完整 query。
- **(b) 未接 #62 续页**：文字委托未完全兑现；在有界合成切片（≤10 条）内 lead 记录为**明确后置项**，本候选**不宣称“已消费 #62 分页”**。触发条件：**>10 行 / 500 行、全量验收或真实接入前必须接入有界 continuation 与 UI 续页**；#62 原 `requirements.read` 分页语义与回归保持通过，时间轴独立能力拒绝混用分页字段。
- **(c) 浏览器合成桥用 fixture ports**：合成验收可接受；Vite bridge 确实调用真实 `createManagedBackendRuntime({ports: fixture.ports}).openView(...).query`，但只走注入 `ports.timeline` 分支，不覆盖真实受管 store 分支，首版 6/6 掩盖 F1–F3。本次已补**集成层真实默认受管 R-101 路径回归**与可复现探针证据（上）；浏览器 6/6 仍只覆盖合成 fixture，不宣称其覆盖受管 store 分支。
- **(d) 注入源撤权后从未观察旧句柄即重授权可读新基线**：注入端口残余，可接受；真实接入前须由 store/可信 revision 权威 fence。F1/F2 为独立缺陷，不因此豁免，已分别修复并补回归。

## 原目标与本次交付

现有客户端只展示 `requirements.read` 的最小字段（id/title/plannedDate），没有生命周期节点、下一节点、改期历史或依据。本次沿真实 `ViewClient`/受管 runtime 入口补齐一条**授权、只读、可组合的 Workbench 时间轴投影**并在合成浏览器 harness 中交付可用界面：

1. **公共契约**（`packages/contracts/src/view.ts`）：新增 `workbench.timeline.read` 的返回类型 `WorkbenchTimelineResult`、`TimelineRequirementView`、`TimelineNodeView`、`TimelineEvidenceView`、`TimelineRescheduleView`、`TimelineNextNodeView`、`TimelineLifecycle`；`ViewRequest` 增加可选 `lifecycle: 'active' | 'completed'`（仅时间轴用途；旧能力行为不变）。
2. **DD06 纯投影**（新增 `packages/worknerve/src/domains/perception/timeline.ts`）：`projectRequirementTimeline(input, request)` 消费已提交、已授权的 Context 阶段/里程碑/证据与需求排期，输出规范排序、深冻结的时间轴视图与内容版本 `tl1:<16hex>`。不读存储、不读墙钟、不调用模型；不从标题/日期/数组顺序推断。
3. **R-101 真实 store 与 #49 改期组合**（`packages/worknerve/src/infrastructure/r101-store.ts`）：`R101RescheduleCommand` 增加可选 `occurredAt`（带显式 `Z`/`±HH:MM` offset 的合法 instant）；同事务在新增加法表 `reschedule_time(seq, occurred_at)` 记录发生时刻；新增只读、需当前 grant 的 `readTimelineSchedule`。既有 `read()` 返回形状、事件、收据、读单元、Delta、#61 上下文表与 M2 行为不变；无 `occurredAt` 的改期仍被接受，但时间保持未知。
4. **受信装配与授权**（`packages/worknerve/src/capabilities/index.ts`、`composition/index.ts`）：
   - 受管 `r101DatabasePath` 运行时由 R-101 store 的已提交 Context 投影 + `readTimelineSchedule` 生成 `R-101` 时间轴；阶段/边/证据与下一节点来自真实 #61 Context seed（`R-101-P3 Verification` 由显式 `state:'next'` 得出），证据保留 `observedAt`，改期发生时刻来自 #49 真实提交。**受管授权/交付 fence 使用 `store.contextReadable`（加可选外部 access）而非默认 false 的旧 `mayRead`；所有 scope（含 completed/空集）先授权后投影；结构化 requirement 根不参与节点投影。**
   - 注入 `RuntimePorts.timeline` 的合成世界（浏览器 harness）由受信 composition 先按当前 `RequirementAccess.mayRead` 粗粒度授权裁剪、再按范围过滤/投影，交付前再次复验每项许可；隐藏记录不进入结果、计数、质量或版本。每个 view 句柄在已交付范围失去许可/观察到撤权后永久 fenced，重授权后旧句柄不复活，仅新句柄读新基线。
   - 新能力拒绝分页/续页字段（`invalid-request`）与非法 `lifecycle`，保持 `requirements.read` 分页令牌与 `requirements.context.read` 目的隔离；无 resolver 时 `unavailable`；未知 capability 仍 `unsupported`。
5. **业务时区格式化**（`packages/presentation/src/index.ts`，`packages/dsh-plugin/src/client/index.ts` 导出）：`formatBusinessZonedTime(instant, timeZone)` 将权威 instant 在已确认业务时区（合成场景 `Asia/Singapore`）格式化；**date-only 计划日期不经过该函数**，原样展示，不做宿主/浏览器时区换算。
6. **浏览器 UI**（`tests/harness/browser/app.tsx`、`style.css`、`vite.config.mts`）：在现有 Vite + React + Playwright 合成 harness 中扩展为时间轴；合成桥经真实 `createManagedBackendRuntime({ ports: fixture.ports }).openView(subject).query({capability:'workbench.timeline.read', ...})` 读取，不绕过运行时授权；发生时间直接使用 presentation 导出的 `formatBusinessZonedTime`。

## 时间轴公开结果语义

成功结果：

```text
{ status:'ok', scope:'active'|'completed'|'requirement',
  businessTimeZone:'Asia/Singapore', coverage:'complete'|'partial'|'unknown',
  limitations: ContextLimitation[], version:'tl1:<16hex>',
  items: [{
    id, title, lifecycle:'active'|'completed',
    schedule: { original, current, rescheduled, coverage,
                changes:[{ prior, next, occurredAt? }] },
    nodes:[{ id, kind:'phase'|'milestone', label, state?, plannedDate? }],
    nextNode:{ id, label, plannedDate? } | null,
    evidence:[{ id, nodeId, label, observedAt?, source?, version? }],
    quality:{ coverage, limitations }
  }] }
```

- **默认进行中**：不传 `lifecycle` / `requirementId` 时 `scope='active'`，只返回已提交 `lifecycle:'active'` 的已授权需求；`lifecycle:'completed'` 才返回已完成；指定 `requirementId` 时 `scope='requirement'`，可显式查看已完成项。未授权/不存在/隐藏目标统一 `unavailable`。
- **原计划与改期**：`schedule.original` 永不改写；`current` 是当前提交计划；`changes` 按提交顺序包含每次真实改期 `prior→next` 与可选 `occurredAt`。`rescheduled = changes.length > 0`。
- **未知不猜**：
  - 节点 `plannedDate` 缺失或非法时不输出该字段；UI 显示“计划日期未知（来源未提供）”，该节点不会获得时间轴日期锚点。
  - 改期 `occurredAt` 缺失或非法（例如无 offset 的本地时间）时省略该字段并使质量降级（非法时 `invalid-source-record`）；绝不使用 `observedAt`、`prior`/`next` 或当前日期替代。
  - `nextNode` 仅在生命周期节点中**恰有一个**显式 `state:'next'` 时投影；为零、多个或状态缺失时 `null`（歧义不取最早日期）。R-101 为 `R-101-P3 Verification`；合成 R-104 下一节点有名称但无日期；R-107 无显式 next 状态 → `null`。
  - `occurredAt` 保留原始带 offset 的 instant；UI 在业务时区展示发生时间，并同时标明“计划日期（date-only，不做时区换算）”。
- **部分/未知覆盖**：需求级 `quality.coverage` / `limitations` 保留，零可见节点但有 `partial/unknown` 覆盖的需求仍在列表中并显示“节点覆盖部分/未知，无可见节点不代表没有阶段/里程碑/下一节点”；整体质量若包含部分项则聚合为 `partial`/`unknown`，空范围在非 `complete` 覆盖下不宣称“没有需求”。UI 绝不使用“无事项”措辞。
- **内容版本只由授权可见内容与质量计算**：隐藏世界（B 的 R-102 标题）变化不改变 A 的 `version`；A 可见变化（R-101 标题）会改变。结果递归冻结（节点/证据/改动/计划）。版本哈希沿用现有非密码学 FNV 风格，仅用于内容版本/展示，不作授权令牌。

## 浏览器操作回放、焦点与视口、授权前后可见内容

实际环境：Windows 11 专业版 10.0.26300 x64；Node `v26.15.0`；Chrome `158.0.8127.109`（Playwright channel `chrome`，headless）；`@playwright/test` `1.65.2`；Vite `8.2.4`；视口 `360×760`（与现有 `tests/browser/playwright.config.ts` 一致）。

复跑命令（先构建 dist 以便 Vite 解析 bundle；现有 `test:browser` 脚本等价）：

```powershell
Set-Location D:\itemPerson\dsh-worknerve-wt\m3-atlas-timeline
node ./node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache
node node_modules/@playwright/test/cli.js test --config tests/browser/playwright.config.ts
```

实际结果：**6 passed（首版 5.3s；整改后使用共享 formatter 重跑 5.2s）**——原 `foundation.spec.ts` 1 例保持通过，新增 `timeline.spec.ts` 5 例全部通过。新增用例即独立可回放的浏览器操作脚本与断言（每例先 `POST /fixture/control reset`，仅合成控制端点可 `reset/update/coverage/revoke/grant`，同源校验）；完整步骤在 [tests/browser/timeline.spec.ts](../../tests/browser/timeline.spec.ts)，fixture 在 [tests/fixtures/timeline.mjs](../../tests/fixtures/timeline.mjs)。

| 浏览器用例 | 操作回放（摘要） | 实际观察 / 断言 |
| --- | --- | --- |
| 默认进行中、主动已完成、R-101 两次改期与依据 | 打开 A（默认 radio “进行中”已选）→ 读取需求 → 断言列表/计划/改期/下一节点/节点 → 键盘聚焦“展开改期依据 1”按 Enter → 断言面板 → 按 Escape → 展开依据 2 → 点“回到原日期与需求” → 选“已完成”读取 | 默认列表含 R-101/R-103/R-104，不含 R-105/R-102/R-106；R-101 显示原计划 `2026-12-18`、当前计划 `2026-12-22`、“已改期 2 次（原计划保留）”及两次变更 `12-18→12-20`、`12-20→12-22`；下一节点 `Verification 2026-12-22`；P4 `Release decision` 无日期显示“计划日期未知（来源未提供）”且无 `time`；展开前证据不在 DOM；展开后“变更 1 改期依据”出现发生时间 **2026-12-15 10:30:00（业务时区 Asia/Singapore）**、新计划日期 `2026-12-20`（date-only 未换算）、获准证据 `Implementation checkpoint accepted`/`Verification readiness evidence`、观察时间 `10:25:00`/`14:40:00`、来源/版本、证据恰 2 条；`Escape` 收起面板、`aria-expanded=false` 且焦点回到原按钮；展开依据 2 可见 `14:45:00`；点击“回到原日期与需求”后 `document.activeElement` 为 `[data-original-plan="R-101"]`，同一需求卡片与已展开面板仍可见；切“已完成”后列表仅 R-105（含已完成徽标、原计划 `12-05`/当前 `12-12`）。 |
| 未知节点不猜日期、部分覆盖不显示为无事项 | 打开 A 读取 → 检查 R-104/R-107/R-103 → 控制设置 `coverage=partial` 后查询已完成 → 再设 `unknown` 查询 | R-104 下一节点 `Pilot readiness` 显示“计划日期未知（来源未提供，不推断）”且 next-node 内无 `time`；R-107 显示“来源未明确下一节点（不按日期猜测）”且无 `[data-next-node]`；R-103 部分覆盖仍可见，显示“没有可见节点不代表没有阶段、里程碑或下一节点”与“部分覆盖”；页面不含“无事项”；部分覆盖+已完成空结果显示 `.coverage-banner`（`source-partial`）与“无法断定没有已完成需求”，不出现“没有可见的已完成需求”；`unknown` 时同理显示覆盖未知。 |
| 授权前后可见内容；展开中撤权立即清除 | 切到 B 读取 → 断言仅 B 世界 → 切回 A 读取 → 展开依据 1 → 挂起一次后台刷新（`page.route` 暂停 `/fixture/query?subject=A`）→ 触发更新使后台刷新在途 → `control revoke A` → 断言清屏/禁用 → 释放迟到响应再等待 | B 列表仅 R-102，无 R-101/证据文本/`R-101-V1`；A 展开后证据与 `10:30:00` 可见；撤权后 `role=status` 立即“需求不可用”、`role=alert` 出现“访问已撤销，已立即清除受限内容”、列表为空、证据标签/`R-101-V1`/发生时间全部不在 DOM、读取按钮与范围单选均 disabled；释放迟到刷新后再等 250ms 仍为空，未重显受限内容。 |
| 切换筛选不混入前一范围、旧请求迟到不重显 | 已完成 A 读取（R-105）→ 对进行中请求 `page.route` 暂停 → 切进行中读取，断言 loading 时旧列表已清除且为空 → 放行后仅进行中 → 再启动已完成请求并在其响应前切回进行中读取（取消/新代次）→ 用有效 JSON 迟到 fulfill 旧已完成请求 → 等待断言 | 已完成读取后列表仅 R-105；点击进行中读取后 `role=status`“正在读取需求”且列表 count=0（旧范围行已移除）；放行后 R-101 等出现且无 R-105；迟到的旧已完成响应（含 `R-105`/`Legacy release retired`）未覆盖当前视图，列表仍为进行中 R-101 且无 R-105，状态仍“读取完成”。前端使用 `AbortController` + epoch/token 双重栅栏：旧 foreground/background 响应在 token/epoch 不符或已关闭时丢弃。 |
| 后台更新不移走视口、焦点与展开保持 | A 读取 → 键盘展开 R-101 依据 1 → 滚到底部（记录 `window.scrollY` 期望 >200）→ `control update R-108` 改为更长标题触发后台授权更新 → 等到新标题出现 → 比较 `scrollY`、焦点、展开面板 | 新标题 `Warehouse cutover (background refreshed)` 出现；`afterScroll === beforeScroll`（即使标题换行使布局高度变化，`useLayoutEffect` 在绘制前恢复捕获的视口）；`toggle` 仍为 `document.activeElement`、`aria-expanded=true`、依据面板与证据仍可见、原计划与“已改期 2 次”保持；页面无横向溢出（`scrollWidth <= innerWidth`）。 |

## 适用 P2 对照（仅本次覆盖片段，不签正式 P2/FR13 验收）

| 原 P2 ID | 本次相关行为 | 实际证据 | 未覆盖 / 限制 |
| --- | --- | --- | --- |
| D-01 | 默认活动范围不混入完成项；主动查询才看完成项；切换范围不混结果 | 集成：默认 A 活动列表不含 R-105、B 不含 R-106；完成范围仅 R-105/R-106；浏览器用例 1、4 | 仅合成 10 条需求；未做原 16 条 Atlas fixture/500 行全量分页统计；时间轴列表本身未接 #62 续页 |
| D-02 / D-05（片段） | 下一节点按显式状态；改期后仍保留阶段/里程碑与下一节点 | 集成 R-101 `nextNode=P3 Verification`、R-104 显式无日期、R-107 无 next=`null`、多 next 歧义→`null`；受管 R-101 由真实 store 上下文投影 | 不含逾期倒计时/持续风险/并行多实例完整 D-05 场景；未消费 #67 风险投影 |
| D-03 | 未排期/无日期不编造日期、不造风险 | 集成 malformed plannedDate/occurredAt 省略并降质量；浏览器 R-104/R-107/P4 未知日期断言 | 仅合成字段缺失/非法；未接真实来源日历/TZ 规则 |
| D-07（片段） | 未知/部分覆盖与空集区分；隐藏/未授权不泄露存在性 | 集成 partial/unknown 空完成范围仍非 complete；隐藏 R-102 不改变 A 版本；未授权目标统一 unavailable；浏览器 R-103/部分空范围 | 未覆盖冲突/过期/全量搜索双主体负例；注入 fixture 的 source 级过滤为合成切片 |
| T-04 | 改期发生时刻与新计划日期分开，二者可定位/回显 | 集成 `occurredAt` 保留 offset；presentation 断言 `18:30Z→次日 02:30 SGT`、date-only 不变；受管 R-101 两次真实 `applyReschedule` 的发生时刻；浏览器面板同时显示“发生时间（业务时区 Asia/Singapore）”与“计划日期（date-only，不做时区换算）” | 无 Atlas 连续时间轴缩放/刻度/世界坐标；仅为列表原位卡片，不是完整 Atlas 引擎 |
| I-01（片段） | 原位置展开改期依据，可回到原日期与需求且焦点保持 | 浏览器用例 1：Enter 展开/`Escape` 收起并焦点回到触发按钮/“回到原日期与需求”焦点落到 `[data-original-plan]`，同需求仍可见；后台更新后焦点与展开保持 | 无完整 Atlas 镜头缩放/选择栈/跨层导航状态往返；未做真实 Windows 触控板 |
| Q-02（片段） | 键盘可达/焦点恢复/减少动效不影响静态信息 | 浏览器用例 1、5：原生 button/radio/input、键盘 Enter/Escape、`toBeFocused`、无 `reducedMotion` 特判；用例 6 无横向溢出 | 未做 axe/对比度全量审计、主题矩阵（Q-01）、真实宿主键盘；未实现/验收动效（A-01–A-06） |
| Q-05（片段） | 撤权/关闭/重挂载清理订阅、受限内容不保留、恶意/隐藏数据不泄露 | 浏览器用例 3（撤权清屏、迟到刷新不复活）、原 foundation 用例（切身份关闭旧 EventSource、关闭数据源、取消查询）；集成撤权旧/新句柄、重启持久撤权 | 未做长时间重复挂载/内存/计时器泄漏统计、真实 DSH 宿主卸载、断网恢复 |
| P-04（片段） | 后台更新、迟到旧响应、切换范围隔离 | 浏览器用例 4、5；前端 token/epoch/AbortController；集成隐藏变化不改变版本、受管旧句柄不复活 | 非 #64/#65 生产 push/Delta 帧通道；浏览器使用合成 SSE 失效提示 + 重新授权 query，不宣称实时宿主交付 |

## 实际验证命令与结果

第一轮整改后生产源码与构建（最终候选；以下命令均在 F1–F3 修复及低风险整改落地后重建并实跑；报告提交只改文档）：

| 命令 | 结果 |
| --- | --- |
| `node ./node_modules/typescript-native/bin/tsc -p tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | PASS，exit 0，4 项目（contracts/presentation/core/dsh-plugin） |
| `node --test tests/integration/timeline.test.mjs` | PASS，**12/12**，exit 0（首版 10 例 + F1/F2/F3 新增 2 例；最终源码重建后实跑） |
| `node --test tests/integration/*.test.mjs` | PASS，**383/383**，exit 0（原 371 + 首版 10 + 整改新增 2；#49/#60/#61/#62/#64/#65/#66/#67 与 delta/R101 全量保持；最终源码重建后实跑） |
| `node --test tests/integration/view-snapshot.test.mjs tests/integration/view-delta.test.mjs tests/integration/context-graph.test.mjs tests/integration/context-page.test.mjs tests/integration/r101-context.test.mjs` | PASS，224/224，exit 0 |
| `node scripts/check-architecture.mjs` | PASS，exit 0；Source graph 42 modules / 105 declared edges；10 个 bundle（contracts 6 + presentation 1 + core 1 + dsh-plugin backend/client 2）边界/输入全部通过（最终源码重建后重跑） |
| `node --test tests/architecture/*.test.mjs` | PASS，36/36，exit 0 |
| `node_modules/.bin/vitest.cmd run tests/foundation` | PASS，2 文件 / 18 例，exit 0 |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | PASS，8/8，exit 0（M1 历史状态未改） |
| `node --test scripts/tests/*.test.mjs` | PASS，49/49，exit 0 |
| `node tests/harness/main.mjs` | PASS，exit 0；`A: R-101 Release preparation · 2026-12-18`，`B: R-102 Intake review · 2026-12-21`（旧展示回归） |
| `node node_modules/@playwright/test/cli.js test --config tests/browser/playwright.config.ts` | PASS，6/6（foundation 1 + timeline 5），exit 0，5.2s（整改后使用共享 presentation formatter 重跑）；Chrome 158.0.8127.109 / Node 26.15.0 |
| `git diff --check` | PASS，exit 0 |

未将报告/测试数量当作验收；未执行 `pnpm` 包装脚本（本机 pnpm shim 输出为空，沿用既有直接入口；CI 由 lead/整合入口读回）。

## 新增/修改文件清单

生产源/契约：

- `packages/contracts/src/view.ts`：新增时间轴结果/节点/证据/改期/下一节点类型、`WorkbenchTimelineResult`、`ViewRequest.lifecycle` 与 `ViewQueryResult` 加法联合。
- `packages/worknerve/src/domains/perception/timeline.ts`（新增）：DD06 纯投影 `projectRequirementTimeline`、zoned instant/date 校验、`RequirementTimelineSource` 端口类型。
- `packages/worknerve/src/infrastructure/r101-store.ts`：`occurredAt` 校验/可选写入、`reschedule_time` 加法表、`readTimelineSchedule` 授权读；旧 API/表/形状保持。
- `packages/worknerve/src/capabilities/index.ts`：`ViewClientOptions.timeline` 与 `workbench.timeline.read` 路由、参数/目的校验。
- `packages/worknerve/src/composition/index.ts`：`RuntimePorts.timeline`/`businessTimeZone`；受管 R-101 时间轴（F1/F2/F3 整改：受管权威 `managedTimelineAllowed`、所有 scope 先授权、completed 质量来自受管 Context、显式忽略 requirement 根语义在投影）与注入源授权裁剪/最终复验/句柄 fence；注入 `createViewClient`。
- `packages/worknerve/src/domains/context/snapshot.ts`：仅让共享 `describeViewSnapshotData` 对时间轴联合保持 total/保守（时间轴不声明 #64 push 生命周期）。
- `packages/presentation/src/index.ts`：`formatBusinessZonedTime`（业务时区 instant 格式化，date-only 不经过）。
- `packages/dsh-plugin/src/client/index.ts`：重导出 `formatBusinessZonedTime`。

测试/合成数据/harness：

- `tests/fixtures/timeline.mjs`（新增）：A/B 两世界合成记录（R-101 两次改期与带 offset 发生时刻、R-103 partial 无节点、R-104 未知日期下一节点、R-107 无显式 next、R-105/R-106 已完成、R-108/109/110 背景滚动项）；可 `reset/revoke/grant/coverage/update` 的控制与订阅。
- `tests/integration/timeline.test.mjs`（新增）：**12 个集成用例**（首版 10 + 整改 2：受管默认同句柄/未授权主体/真撤权/质量，以及 requirement 根忽略/未知 kind 仍降级）。
- `tests/browser/timeline.spec.ts`（新增）：5 个 Playwright 用例（见上）。
- `tests/harness/browser/app.tsx`、`style.css`、`vite.config.mts`：真实时间轴 UI/样式/合成桥（授权 query、SSE 合成失效事件、控制端点、reset 在关闭后重建 runtime 以隔离测试）；发生时间改用共享 `formatBusinessZonedTime` 导出（Vite `fs.allow` 增加 workspace `packages/dsh-plugin`/`packages/presentation`）。

文档：`docs/reports/WN-M3-ATLAS-TIMELINE.md`（本报告）。

## 关键独立预期与反例覆盖（集成测试 12 例）

1. 默认 active 列表与显式 completed/requirement 查询；A/B 世界隔离；隐藏/不存在目标统一 `unavailable`；旧 `requirements.read` 仍可用。
2. R-101 原计划 `12-18`、当前 `12-22`、两次变更（含发生 instant）、下一节点 `P3 Verification 2026-12-22`、P4 无日期不猜；R-104 显式无日期、R-107 无 next=`null`；R-103 partial 零节点仍可见且整体 quality partial。
3. 业务时区：`02:30Z→10:30 SGT`、`06:45Z→14:45 SGT`、`18:30Z→次日 02:30 SGT`、带 `+08:00` 原 instant、无 offset 返回空串；计划日期不改写。
4. partial/unknown 覆盖下已完成空范围仍返回非 complete 质量与限制码，不伪装完整空集。
5. 非法发生时刻（无 offset）、非法 plannedDate、非法 observedAt：省略字段并降 `invalid-source-record`；两个显式 next 节点歧义 → `null`（不按日期选最早）。
6. 撤权后旧/新句柄均不可用；重授权后旧句柄仍不可用、新句柄可读；旧 `requirements.read` 在撤权后返回空授权集合。注入 timeline 的撤权观察与旧句柄 fence。
7. 目的隔离：timeline 携带 `pageSize/continuation` 或非法 lifecycle → `invalid-request`；无 resolver → `unavailable`；未知写 capability → `unsupported`。
8. 隐藏/无关变化（B 的 R-102 标题）不改变 A 的时间轴版本；A 可见 R-101 标题变化改变版本。
9. **真实受管 R-101 store**：初始无改期时展示 Context seed 的 4 节点/下一节点 `Verification 2026-12-20`/证据 V1/V2 与 `observedAt`；**健康质量初始 item/aggregate `unknown`/仅 `source-unknown`（无 `invalid-source-record`/`source-partial`），两次真实改期后 item/aggregate `complete`/无限制**；经 `runtime.r101().applyReschedule(... occurredAt ...)` 执行两次 #49 真实改期 → 原计划 `12-18` 保持、当前 `12-22`、两次变更带发生时刻并渲染为 `10:30:00`/`14:45:00`；非法发生时刻拒绝且不改变结果；相同重放 `replayed:true`，同 command/digest 不同/缺失 `occurredAt` 返回 `conflict`；旧 `r101View` 仍返回 `plannedDate:2026-12-22`；`requirements.context.read` 图保持 5 节点；B/未知主体/撤权后 A 的 completed 全部不可用；`r101().revoke('A')` 后旧/新句柄 active/completed/requirement 全部不可用；关闭并在同库重启后 A 仍不可用。
10. 受管 R-101 改期不带 `occurredAt`：当前日期更新、变更仍记录但 `occurredAt` 字段不存在（未知，不猜）。
11. **F1/F2 受管默认路径同一句柄**（无 `ports`）：`active→completed→requirement→重复刷新` 全部 `ok` 且版本稳定；两次改期后同句柄重取看到最新当前计划/两次变更与完整质量；B、`Mallory` 的 active/completed/requirement 全部 `unavailable`；真撤权后旧句柄与全新句柄 active/completed/requirement 全部 `unavailable`，`r101Perception('A')` 也不可用。
12. **F3 根节点/未知 kind**：含结构化 `requirement` 根 + 合法 phase 的记录投影后节点仅 phase、下一节点正确、质量 `complete`/无限制；加入未知 kind `task` 后该节点被排除、质量 `partial`/`invalid-source-record`，证明不是简单放过所有未知 kind。

## 已知限制、未测项、残余风险与下一步

- **非独立验收**：本报告为实施方自测与候选交付，不签独立 PASS、M3 阶段或产品验收；独立复核需绑定 base `20424af…` 与最终候选 head 重跑并自行构造反例。
- **未接真实宿主/企业**：未运行 `tests/host/*` 真实 DSH 宿主探针、真实 native slot/IPC/权限或真实企业源/凭据/外网；浏览器 harness 是合成验收入口，不等同宿主验收。未测试真实 Windows 触控板/物理滚轮、真实主题矩阵/动效/500 行/长时间资源。
- **(a) 时间轴能力为独立只读 query，不是 #64 observe 订阅**：`workbench.timeline.read` 复用真实 `ViewClient.query` 授权、受管 store 与 Context 授权 fence，但未接入 #64 `observe()`/#65 `observeDelta()` 的 push/Delta 帧生命周期；浏览器 harness 用合成 SSE `changed/revoked/closed` 触发的失效→重新授权完整 query（后台更新保留数据/焦点/滚动，由 epoch/token 丢弃迟到响应）。**复核裁定：可接受为合成切片后置，非独立阻断；不宣称真实宿主 push/Delta 连续性或实时交付，真实受管 R-101 失效驱动仍未接线列残余。** #64/#65 原回归 224/224 保持。
- **(b) 未接 #62 时间轴续页**：`workbench.timeline.read` 对合成世界返回当前授权范围内的完整有界列表（fixture ≤10 项），拒绝混用分页字段以保持 purpose/token 隔离；`requirements.read` 的 #62 分页原语义与 27 例回归保持。**复核裁定：文字委托未完全兑现；在本有界合成切片（≤10 条）中 lead 记录为明确后置项，不宣称“已消费 #62 分页”；触发条件：>10 行 / 500 行 / 全量验收或真实接入前必须接入有界 continuation 与 UI 续页。**
- **(c) 注入 fixture 的撤权语义残余**：受管 R-101 走 store 权威 grant 与持久 context revision；注入 `ports.timeline` 的合成源在“已交付范围失去许可/观察到撤权”后永久 fenced（测试覆盖撤权期间查询及重授权）。若调用方在撤权后从未观察/查询旧句柄、直接重授权，纯注入端口无法从恒定外部策略证明历史撤权，旧句柄可能再次读到新基线；**复核裁定：注入端口残余可接受；真实接入前须以受管 store/可信授权 revision 为权威 fence。未改 #61 既有全局假设。**
- **(d) 浏览器合成桥覆盖边界**：浏览器 6/6 仅验证注入 `ports.timeline` 的合成 UI/交互，不等于受管 store 分支覆盖；受管默认 R-101 路径由集成 12 例（含用例 9/11/12）与可复现探针证据覆盖，见“第一轮独立复核与整改”。
- **R-101 store 加法变更**：新增可选 `occurredAt` 与加法表 `reschedule_time`；旧调用不传时行为不变（仅多一次可能的新表创建 `IF NOT EXISTS`），发生时间未知；`applyReadUnit`/`applyDelta` 产生的 event 在 `readTimelineSchedule` 中作为 occurrence 出现但无 `occurredAt`（未知），不会伪造发生时刻。相同 `command`/`digest` 重放校验 `occurredAt` 一致性（不同/缺失返回 conflict）；无发生时刻的旧收据重放兼容。已在 **383 例**集成中原 M2/R-101 断言全部保持。
- **UI 范围**：合成浏览器界面是列表式原位卡片 + 键盘/焦点/视口验收，不是完整 Atlas 时间轴引擎（无缩放/刻度/虚拟窗口/动画/Inspector/主题/完整 P2）；未改冻结 Atlas HTML/参考资产/权威设计/CI/根配置/锁文件，未新增依赖。
- **下一步建议**：由 lead 更新评审工作区并通知未参与实施的新上下文对**整改后新候选 head**做独立复验；重点重放受管默认 R-101 同句柄/未授权主体/撤权/健康质量与 `occurredAt` 重放冲突反例；若通过普通任务门禁再由 lead 汇总合流并决定后续真实宿主/Atlas 引擎接入或 #62 续页扩展。本报告不签 PASS。

## 结束时实际时间与可得用量

- 首版交付约 2026-12-15 16:46 SGT；第一轮整改于 2026-12-15 16:57–17:03 SGT 在每日 02:00–20:00 窗口内完成（早于 17:25 目标），精确交付时间以最终回执 `Get-Date` 换算为准。
- 可得用量：本会话/任务 token 数、费用与宿主并发额度计数 **Unknown**（宿主未向本实施会话暴露用量计量）；未新增外部请求/模型调用/依赖；整改后本地验证实际耗时：完整集成约 27.4s、架构测试约 35.5s、浏览器 6 例约 5.2s。

## 后续更新（2026-12-16）：真实受管 R-101 时间轴入口与 observe Snapshot 失效刷新

- 分支 `codex/m3-timeline-managed`，base `a3d020a9948fdc62abd185560315b37c31e7744d`（含 #68b 续页、#103/#105）；本轮只做 #68(c) 真实受管浏览器证据与 #68(a) 真实失效驱动，不混入 Delta/真实宿主/企业。
- `workbench.timeline.read` 已接入既有 #64 Snapshot 生命周期：`openView(subject).observe({capability:'workbench.timeline.read', lifecycle? / requirementId?}, observer)` 对真实受管默认 R-101 runtime 与注入源均可用；authority 使用与 query 同一授权投影/version，绑定受信 revision、store head/watch（受管）或注入 changes，撤权/重授权关闭 revoked 并需新 handle；分页字段/filter/sort/lifecycle 非法在 observe 拒绝 `invalid-request`。Delta 未接线，不宣称真实 Delta 连续性。
- 合成浏览器 harness 新增 `?mode=managed` 真实受管入口：Vite `timelineManagedBridge` 启动真实 `createManagedBackendRuntime({ r101DatabasePath })` 临时合成 SQLite/WAL，真实 `view.query`/pager 与真实 `view.observe()` Snapshot 事件经 SSE 转发（`snapshot`/`invalidate`/`closed`）；`reschedule/revoke/grant/restart` 控制直接调用真实 store 的 `r101().applyReschedule/revoke/grant`，不使用 fixture ports 替代 store。fixture 页面 `/` 保持不变并明确标注模式。
- 实际证据（Windows 11 10.0.26300、Node v26.15.0、Chrome 158.0.8127.109、Playwright 1.65.2、Vite 8.2.4）：
  - `node --test tests/integration/timeline-observe.test.mjs`：PASS 2/2（真实受管初始 snapshot/basis/version/quality 与 query 同源；两次真实改期各产生 invalidate→fresh snapshot 更新当前计划/两次变更/完整质量；B 未授权改期不提交不通知；revoke 关闭 revoked 且此后无 snapshot/旧 handle query/observe 均拒；grant 后新 handle 新 incarnation 读取持久基线；注入源隐藏变化不产生事件/版本不变、可见变化产生 invalidate+新快照、非法分页/选择器 observe 拒绝、revoke 后定时器/监听释放）。
  - `node node_modules/@playwright/test/cli.js test --config tests/browser/playwright.config.ts`：PASS **21/21**（旧 20 + 新增 `timeline-managed.spec.ts` 1 例，真实 Chrome）：`/?mode=managed` 标记真实受管 R-101；默认 active 显示 R-101、原计划/当前计划 2026-12-18、下一节点 Verification 2026-12-20；经真实 bridge 两次 `applyReschedule`（occurredAt 02:30Z/06:45Z）后**无需整页刷新**（window marker 保留）当前计划 2026-12-22、已改期 2 次，展开依据 1/2 可见获准证据与业务时区发生时间 10:30:00/14:45:00、观察时间 09:00:00/09:05:00，展开面板与焦点保持；真实 revoke 后 alert/清屏/disabled，挂起的迟到旧响应放行后不重显；grant 后新页面（新 handle）读回持久两次改期基线；真实 runtime restart 重建后重新打开仍读回 `2026-12-22`/2 次改期。
  - 回归：root/browser tsc exit0；Nx build 4 projects exit0；`tests/integration/*.test.mjs` **427/427**；架构 44 modules/112 edges + 架构测试 36/36；foundation 18/18；handover 8/8；governance 49/49；harness PASS；`git diff --check` PASS。
- 限制/残余：真实 managed 证据为本地临时 SQLite/WAL 合成环境，不是真实 DSH 宿主/企业/发布；Delta/observeDelta 帧未接线；#68(d) 注入源从未观察即重授权的历史 revision 残余、真实物理设备/P2/FR13 完整验收等仍保留；不签 PASS/#68 完整/阶段验收。
## 后续更新（2026-12-16）：DSH Web 真实入口与正式合成来源读单元链路

- 分支 `codex/dsh-workbench`，base `d004d232cc99f1c364e24a139da0acf9e6e1a4bb`（后续 main `521e671` 由 lead 同步；本分支未自行 rebase）。安装环境：Windows 11 10.0.26300，`D:\tools\dsh` 桌面 `0.3.0-rc.2`（Cordis 4.2.0，Electron Node v24.22.3），Chrome `158.0.8127.109`，Playwright `1.65.2`；临时 `DSH_HOME`/profile，不改日常配置。
- **正式产品入口**：`packages/dsh-plugin/src/backend/host.ts` 是正式 Host 插件（Loader 加载，`inject: connection, connection.authentication, loader, webServer`），启动真实 `createManagedBackendRuntime({ r101DatabasePath })` 持久合成 SQLite/WAL；`/__worknerve_workbench/timeline|events|control` 全部先经 `ctx.connection.admit`，只把已认证 owner principal 映射到合成 subject A，匿名/非 owner/自报 subject 拒绝，无旁路本地端口。`src/client/workbench.ts` 是正式 DSH Web client 源，构建为 DSH ModuleLoader 包后在 native `shell.overlay` slot 提供 `WorkNerve 需求工作台` 浮动入口/抽屉，包含共享日历（原计划 12-18、下一节点 Verification 12-20、改期 12-20/12-22 动态标记）、原位详情、改期历史、可展开依据（业务时区发生时间、证据观察时间、来源依据）、焦点/Escape/返回日历、关闭重开、撤权清屏和重新连接。`pnpm build` 经 `scripts/build-dsh-plugin.mjs` 生成 `packages/dsh-plugin/dist/dsh` 自包含包（既有 `/backend`/`/client` exports 不变）。
- **来源不绕过业务内核**：`src/backend/synthetic-source.ts` 是正式窄产品合成来源 adapter/client：支持真实 loopback HTTP 两页来源（`WORKNERVE_DSH_SYNTHETIC_SOURCE_URL`）或 Host 内建合成 provider（缺省按当前已提交计划由 Host 决定下一合成观测），映射只拷贝公开 read-unit 字段及可选 occurrence 到 `R101ReadUnit`；Host 自行生成可信 command/digest/epoch，调用真实 `r101().applyReadUnit` → `r101-store.validateReadUnit` 严格校验两页/ID/日期/一致 revision/coverage complete/complete/items，以及可选 occurrence（合法带时区 `occurredAt`、来源 basis 的 id/label/observedAt/source/version、两页 occurrence 必须一致），再经 `reschedule` 同事务写入 fact/event/receipt 与加法 STRICT 表 `reschedule_time`/`reschedule_basis`；旧最小两页 read-unit（无 occurrence）仍兼容、只提交 date-only。重放同 command/digest 校验 occurredAt+basis 一致，不同则 conflict；非法元数据/源失败/未授权/stale epoch 零副作用、不通知、不显示。timeline DTO 加法输出本次改期的 occurredAt 与持久 basis（静态 Context evidence 仍独立列示，不冒充本次依据），query/observe 共用同一投影；来源提交后真实 store watch → #64 Snapshot invalidate/fresh → DSH 日历/详情一致更新。
- **真实 DSH Web 证据**（`node tests/host/dsh-workbench.mjs`，`pnpm test:host:workbench` 等价；输出/退出码）：脚本将正式 `dist/dsh` 包复制进临时 Loader profile，启动真实安装 Host 与 Chrome，先关闭 DSH Web 自有预览提示“继续”（如真实用户），再走用户旅程：匿名 timeline/events/control 均被 401/403 拒绝；从 DSH 页面 `WorkNerve 需求工作台` 按钮打开（mode 文案真实受管 R-101）；看到共享日历 R-101、原计划/当前计划 2026-12-18、下一节点 Verification 2026-12-20；点击日历 12-18 原位打开详情（原/当前/证据）；**外部合成 loopback HTTP 来源**收到 4 次分页请求（两次更新各两页），Host 正式 read-unit 提交 12-20 与 12-22 后，通过真实 observe Snapshot 无需整页刷新更新 current、两次改期、发生时间 10:30:00/14:45:00、证据观察时间 09:00:00/09:05:00，并显示持久来源依据 `SYN-REQ-101-01/02`（label、synthetic-loopback-requirements、version、观察时间 10:30:05/14:45:05）；展开面板保持；关闭后入口仍聚焦可重开并读当前 12-22/2 次改期；延迟旧响应期间真实撤权：observe 关闭 revoked，UI 立即清空/alert/disabled，放行旧响应不重显；grant 后重新连接读取新基线；真实 Host 进程重启（同一 `DSH_HOME` SQLite/WAL）重开页面仍读到 12-18 原计划、12-22 当前、2 次改期及 basis 2。Host trace 实跑标记：`WORKNERVE_DSH_WORKBENCH_READY | WORKNERVE_DSH_SNAPSHOT | WORKNERVE_DSH_INVALIDATE | WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-20 2026-12-15T02:30:00Z SYN-REQ-101-01 ok | ... 2026-12-22 ... SYN-REQ-101-02 ok | WORKNERVE_DSH_OBSERVER_CLOSED revoked | WORKNERVE_DSH_SYNTHETIC_GRANT ok`；退出码 0。
- **正式来源链集成验证**：新增 `tests/integration/r101-source-chain.test.mjs`（2 例，PASS）：真实 loopback HTTP 两页来源→产品映射→`applyReadUnit`→timeline query/observe/reopen 一致（两改期 occurredAt+basis，legacy M2 read 形状不变，exact replay 幂等、同 command 篡改 basis 返回 conflict）；畸形跨页 occurredAt/basis 字段、无 offset、缺 label、负 version、未授权 subject、stale epoch、HTTP 源失败均拒绝且零副作用；旧无 occurrence 的最小两页 read-unit 仍成功且 timeline change 无 occurredAt/basis。既有 `r101-http.test.mjs`（真实 loopback helper 旧场景）保持通过。
- **回归结果（最终重建后重跑）**：root tsc exit0；browser tsc exit0；Nx 无缓存 build 4 projects exit0；architecture-check exit0（47 modules / 118 declared edges；新增产品源/构建脚本）；架构测试 36/36；`tests/integration/*.test.mjs` **429/429**（427 + 新增2）；foundation 18/18；handover 8/8；governance 50/50；harness PASS；Playwright browser **21/21**；`tests/host/dsh-foundation.mjs`、`tests/host/dsh-client-foundation.mjs` 与 `tests/host/dsh-workbench.mjs` 全部实际运行 PASS。
- **边界/残余**：本轮 DSH Web 可用证据来自实际安装的桌面 Host Web 形态（临时 profile/合成 loopback 源/临时 SQLite），不外推 Electron、真实企业来源、真实 DSH 身份绑定/IPC 注册、发布部署或自动调度；外部合成源是 loopback HTTP 或 Host 内建合成 provider，真实企业 Adapter 未接；Delta 帧未接线；#68(d) 注入源历史 revision 残余、完整 P2/FR13/完整 Atlas 引擎/主题动效/真实触控板等仍未验收。不签独立 PASS、完整产品/M3 阶段验收。
## 返工更新（2026-12-16，F-109-01）

- PR #109 独立审查唯一高危阻断：Host 受信 command 曾用进程内递增序号 `dsh-workbench-source-1..N`，重启归零后与 SQLite `receipt(command PRIMARY KEY)` 旧 receipt 冲突；新来源观测被拒或来源推进时跳过中间版本。已在同 worktree/branch 修复，未 push/改 GitHub。
- 修复：`synthetic-source.ts` 新增并导出 `sourceCommandIdentity(pages)`，以映射后的完整 read-unit pages 做 SHA-256 内容寻址，同时生成可信 `command = dsh-workbench-source:<sha256>` 与 `digest = dsh-workbench-readunit:<sha256>`；Host 删除进程内计数器，只调用该函数。相同来源观测在重启后/重试时 command+digest 相同，`receipt` 精确匹配返回 `ok, replayed:true`，不新增 event/不改事实/不通知 observe；不同来源观测（日期/occurredAt/basis/pages 不同）得到不同 command，重启后首个新观测首次请求即 `ok, replayed:false`。旧 direct/legacy read-unit 重放/冲突语义不变。
- UI/默认合成路径加法：`syntheticSchedule` 与 Host 内建 provider 的下一合成观测顺序扩展为 `12-18→12-20→12-22→12-24→12-26`，使 Host 重启后仍可在面板内继续触发来源新观测（不要求开发命令/改库）。
- 新增/更新真实回归：
  - `tests/integration/r101-source-chain.test.mjs` 第 3 例（F-109-01）：4 个合成来源观测的 command/digest 确定且互异；runtime 首次提交 12-20/12-22 后关闭，同 SQLite 重开；同一观测重试返回 `ok, replayed:true`、observe 不新增快照/事件、改期仍为 2；随后首次提交 12-24/12-26 立即 `ok, replayed:false`，timeline 四条改期依次为 `12-18→12-20→12-22→12-24→12-26`，basis 顺序 `PROBE-1..4` 无跳过；之后再次重试 12-24 观测仍 exact replay。
  - `tests/host/dsh-workbench.mjs` 真实 DSH Web E2E 扩展：真实 loopback HTTP 源现提供 4 个更新（`SYN-REQ-101-01..04`，12-20/12-22/12-24/12-26）；首进程提交前两次→撤权/恢复/重启；同 SQLite 重启新页面读回 12-22/2 次后，点击 12-24 与 12-26 两个来源更新，均首次即成功、源请求累计 8 次、UI/详情/日历 current 12-24→12-26、改期历史 3→4 次、basis3/4 及业务时区时间/观察时间正确；`page.reload` 重开仍读回 12-26/4 次/basis4；Host trace 四条 `WORKNERVE_DSH_SOURCE_READUNIT ... ok` 且无 `conflict`。
- 变异验证（捕获后已恢复并重建）：① 临时把 Host command 改回进程内归零计数器 → 真实 DSH 重启 E2E 在 12-24 首次更新处失败（UI 停在 12-22，来源更新未提交）；② 临时给 `sourceCommandIdentity.command` 加随机 UUID（同观测重试新 command）→ 集成 F-109-01 用例失败（不再 exact replay/identity 不确定）。恢复后两套均 PASS。
- 最终验证：root tsc exit0；browser tsc exit0；Nx 无缓存 build 4 projects exit0；architecture-check exit0；架构测试 36/36；`tests/integration/*.test.mjs` **430/430**（427 + 原新增2 + F-109-01 1）；foundation 18/18；handover 8/8；governance 50/50；harness PASS；Playwright browser 21/21；`tests/host/dsh-foundation.mjs`、`tests/host/dsh-client-foundation.mjs` 与扩展后的 `tests/host/dsh-workbench.mjs` 全部实际运行 PASS。残余同前；不签独立 PASS。
## 返工更新（2026-12-16，F-109-02）

- PR #109 复审唯一阻断：`sourceCommandIdentity` 直接 `JSON.stringify(pages)`，而 mapped occurrence/basis 保留外部 JSON 对象键顺序；同一来源观测仅键序不同就得到新 command/digest，绕过旧 receipt，可重复提交旧改期并回退 current。
- 修复：`synthetic-source.ts` 新增并导出 `canonicalReadUnitText(pages)`，递归按对象键字典序排序后序列化（数组顺序保持、未知字段保留给 store 严格拒绝、number/数组语义按 JSON 一致），`sourceCommandIdentity` 在 SHA-256 前统一使用该规范文本生成 command 与 digest；Host 仍只使用此身份，无其他改动。HTTP JSON 空白在解析时已消除；规范输出对解析前后等价输入一致。
- 新增回归：
  - `tests/integration/r101-source-chain.test.mjs` 第 4 例（F-109-02）：嵌套键序全反转/JSON 美化往返 → canonical 文本、command、digest 完全相同；数组顺序反转 → command 不同；未知字段被 canonical 保留（文本含 `unknownVendorField`）且 store 严格 `invalid`。真实 runtime 依次提交 CANON-1..4（current 12-26/4条）后，重试旧 CANON-1 的键序反转变体 → `ok, replayed:true`，无新 observe 事件/版本不变、current 仍 12-26、历史仍 4 条且顺序/ basis `[CANON-1..4]` 不变。
  - `tests/host/dsh-workbench.mjs` 真实 DSH Web 扩展：真实 loopback HTTP 源在4次更新（current 12-26、4条）后，先记录 Host trace snapshot/invalidate 计数；强制源对同一旧 SYN-REQ-101-01 观测以 occurrence `{basis, occurredAt}`/basis 键全逆序且带 JSON 两空格缩进返回两页；已认证 peer route `POST action:'reschedule'` 返回 http200 `ok:true, result.status:'ok', result.replayed:true`，源请求累计 10（2 页重试）；等待后 Host trace 的 `WORKNERVE_DSH_SNAPSHOT`/`WORKNERVE_DSH_INVALIDATE` 数与重试前完全一致、无 conflict；DSH 面板/详情仍 current 12-26、original 12-18、改期历史4次、`[data-worknerve-change]` 恰好4个。
- 变异验证：临时把 `sourceCommandIdentity` 的输入改回 `JSON.stringify(pages)`（去 canonical 排序）→ F-109-02 集成断言失败（canonical/command/digest 不等），真实 DSH E2E 失败（旧键序变体未返回 replayed:true）；已恢复原实现并重建，两套均 PASS。
- 最终验证见下（恢复后）：root/browser tsc、Nx build、architecture-check、架构测试、完整集成（427+原2+F-109-01+F-109-02 = **431**）、foundation/handover/governance/harness、browser 21、旧 host probes 与扩展 `dsh-workbench` 真实 E2E 全 PASS。残余同前；不签独立 PASS。
## 后续更新（2026-12-16）：后台合成来源自动同步与 R-101 持久 revision 水位

- 工作区：新隔离 worktree `D:\itemPerson\dsh-worknerve-wt\dsh-source-sync`，分支 `codex/dsh-source-sync`，base `10daca4849fecfd37d03a0944ab5e5a9ce86e444`（含 PR #109）。目标：把“用户点按钮才拉来源”的演示闭环补成可持续后台同步，并防止旧来源 revision 回退/重复。仅合成 loopback 源/临时 DSH Web profile，未接真实企业/外网/凭据/发布。
- **R-101 owner 持久来源水位**（`packages/worknerve/src/infrastructure/r101-store.ts`）：read-unit 校验返回值加法携带 `sourceRevision`（仅带 `occurrence`/provenance 的 sourced 页面；旧无 occurrence 最小两页 read-unit 保持兼容、不参与水位）；`reschedule` 在 `BEGIN IMMEDIATE` 同事务中于 receipt 重放分支之后、任何写入之前检查新 STRICT 表 `source_watermark(requirement_id PRIMARY KEY, revision INTEGER >=0, seq REFERENCES event(seq))`：不同 sourced 观测 `sourceRevision <= 已提交高水位` 返回 `{status:'stale'}` 并 ROLLBACK，零 fact/event/receipt/basis/水位变更且不通知；严格更高 revision 的新观测与 fact/event/receipt/basis 同事务提交并 upsert 水位；旧观测精确 command/digest 重放仍先命中持久 receipt（`ok,replayed:true`，即使已有更高 revision/键序变体重排）。畸形/unknown 字段/同日期无变化失败/stale epoch/未授权/冲突均零推进。表为 `CREATE TABLE IF NOT EXISTS` 加法迁移，不改旧表；M2/旧 readUnit/direct `applyReschedule` 回归保持。`source_watermark` 重开 SQLite 持久。
- **内建 provider revision 单调**（`synthetic-source.ts`）：`SyntheticUpdateHint` 加法可选 `revision`，默认7；Host 内建手动演示路径按 current 给 12-20/22/24/26 分配 revision 7/8/9/10；外部 loopback 源继续自持 7/8/9/10/11。HTTP reader 增加 5s `AbortSignal.timeout` 便于关闭时有界等待 in-flight。
- **Host 后台 poller**（`packages/dsh-plugin/src/backend/host.ts`）：仅在配置 `WORKNERVE_DSH_SYNTHETIC_SOURCE_URL` 时启用外部来源；`WORKNERVE_DSH_SYNTHETIC_SOURCE_POLL_MS` 默认 1500ms，显式0关闭（现有手动 E2E 设0保持原证据）；非法/负值回落默认；未配置 URL 时绝不自动轮询内建 provider。poller 用串行 `setTimeout`（无重叠），与手动 `/control reschedule` 共用 `requestSourceSync` single-flight promise（并发触发加入同一读/提交，不重复）；每轮走真实 loopback 两页 HTTP→`readRequirementReadUnit`→`sourceCommandIdentity` canonical→`applyReadUnit`→真实 store watch/observe SSE 自动更新 UI；同一已发布观测重复轮询 exact replay 不产生事件/通知。失败状态（unavailable/invalid/incomplete/stale/conflict/stale-epoch）不提交，指数有界退避 `min(pollMs*2^failures, max(pollMs*8,1000))`，成功恢复重置；trace 只输出固定 status/计数/delay，不含 URL/响应体/凭据；`ctx.effect` cleanup 置 stopping、clearTimeout timer、等待有界 in-flight 后关闭 observers/runtime。`sourceStatus` 内存有界。
- **集成验证**（`tests/integration/r101-source-chain.test.mjs` 新增第5例，套件 432/432）：内建 provider 多步 revision `[7,8,9,10]`；提交 rev7/12-20 写水位 `['R-101',7,seq1]`；同/低 revision 不同观测均 `stale`，无事件/无 version 变化/DB event=1 receipt=1 basis=1 不变；rev8/12-22 首次 ok 水位8；旧 rev7 同观测 replay `replayed:true`，旧 revision 不同内容 stale 且 current 保持12-22；非法 occurrence 高 revision invalid 零推进；同日期 no-op rev10 invalid 零推进；rev9/12-24、rev10/12-26 顺序提交水位9/10、4条 basis `W-1..W-4`；关闭重开同 SQLite 后 rev10 不同内容 stale、rev11/12-28 首次 ok、当前12-28；随后 legacy 无 occurrence 最小 read-unit 仍可提交 date-only 且水位保持11/event=6。既有 loopback/read-unit/键序/F-109-01/02 等回归保持。
- **真实 DSH Web 自动同步 E2E**（新增 `tests/host/dsh-source-sync.mjs`，`test:host:source-sync`）：安装 DSH Desktop `0.3.0-rc.2`（Cordis4.2.0）+真实 Chrome，临时 profile 加载正式 `dist/dsh`，真实独立 loopback HTTP 合成源按当前发布观测提供两页；`POLL_MS=120` 后台轮询。实际输出：`DSH Web auto-synced 12-20 -> 12-22 via background poll + real observe without any source button click.` 测试全程未点击任何来源改期按钮；打开面板见首轮自动提交的 12-20，发布 rev8/12-22 后详情/日历经真实 observe 自动更新 current 12-22、原计划保持12-18、改期历史2、发生时间 2026-12-15 14:45:00、来源依据 AUTO-2 及观察时间14:45:05；同一 rev8 idle 450ms 后 Host trace snapshot/invalidate 计数不变（重复 poll exact replay 无事件）。随后发布不同内容旧 revision7/12-31 AUTO-OLD-7 → Host trace 出现 `... AUTO-OLD-7 stale`，UI 保持 12-22/2条、不显示旧观测/不回退、无 snapshot/invalidate；再发布 rev9/12-24 → 退避后自动恢复提交，UI current 12-24/历史3、basis AUTO-3；源 503 期间 trace `... unavailable`、UI保持12-24不提交；恢复服务并发布 rev10/12-26 → 自动更新 current 12-26/历史4、basis AUTO-4（发生时间14:45:00/观察时间14:45:05），详情恰好4条改期。停止 Host 后等待500ms源页请求数不再增长（无残留 timer）；同一 SQLite 重启真实 Host 新页面读回 12-26/4条，随后发布 rev11/12-28 → 无点击继续自动更新 current 12-28/历史5、basis AUTO-5（发生时间10:30:00/观察10:30:05）。Trace 断言含 `WORKNERVE_DSH_SOURCE_POLL_CONFIG mode=external-poll pollMs=120`、AUTO-1..5 五条 `SOURCE_READUNIT ... ok`、`AUTO-OLD-7 stale`、`... unavailable`、`SOURCE_POLL retry status=stale/unavailable`，无 `conflict`；实际 source HTTP page requests 110（最终运行），exit0，临时截图 `.nx/worknerve-dsh-source-sync.png`。另在同一 SQLite 以手动模式 Host（POLL_MS=0）验证并发 single-flight：源第二页被门控挂起期间两枚已认证 reschedule POST 并发到达，仅产生2次源页请求、两响应同一 token 且 replayed:false、UI 只新增一条 12-30/AUTO-6（发生时间14:45:00/观察时间14:45:05），历史恰好6条。最终运行源 HTTP page requests 110。原有手动真实 E2E `tests/host/dsh-workbench.mjs` 显式 `POLL_MS=0` 后全部核心证据保持通过（4条更新/撤权迟到旧响应/恢复/重启/键序重试）。
- **定向变异**：① 临时禁用 `reschedule` 水位检查（`if (false && ...)`）→ 集成第5例失败：同/低 revision 不同观测返回 `{status:'ok',...}` 而非 `{status:'stale'}`；恢复后5/5 PASS。② 临时禁用 Host 底部 poller 启动条件 → 真实 DSH 自动同步 E2E 在等待首轮自动 12-20 当前计划处超时失败（日历仅显示20下一节点，未自动提交）；恢复并重建后 auto E2E exit0。
- **最终回归（恢复后重建）**：root tsc exit0；browser tsc exit0；Nx build 4 projects exit0；architecture-check exit0（47 modules /118 edges）；架构测试36/36；`tests/integration/*.test.mjs` **432/432**（431+新增水位1）；foundation18/18；handover8/8；governance50/50；harness PASS；Playwright browser21/21；`tests/host/dsh-source-sync.mjs`、`tests/host/dsh-workbench.mjs`、`tests/host/dsh-foundation.mjs`、`tests/host/dsh-client-foundation.mjs` 全部真实运行 PASS。改动：r101-store.ts、synthetic-source.ts、host.ts、根 package.json 增 `test:host:source-sync`（无新依赖/锁）、README 短更新、现有报告本段、新增 `tests/host/dsh-source-sync.mjs`、扩展 `tests/integration/r101-source-chain.test.mjs` 与手动 E2E 显式 `POLL_MS=0`。
- **残余/边界**：真实 DSH Web 证据仍是安装桌面 Web 形态+临时 profile+合成 loopback HTTP 源+临时 SQLite；不推出 Electron/真实企业/真实身份 IPC 注册/发布。未建通用队列/调度平台、真实 webhook、外网/凭据、真实分页游标、多需求多用户；poller 为单需求合成源，HTTP timeout 5s，未做流式/ETag/条件请求或持久化同步游标；source_watermark 只约束 sourced read-unit，旧无 occurrence 最小 read-unit/direct reschedule 保持既有兼容语义；并发触发通过 Host single-flight 共享同一 promise；真实 E2E 覆盖重复 poll 不重复事件以及 stale/outage/restart，并另在同一 SQLite 上以手动模式 Host（POLL_MS=0）验证并发：源第二页被门控挂起时两枚已认证 reschedule POST 并发到达，加入同一 in-flight，仅2次源页请求、两响应同 token 且 replayed:false、UI 仅新增12-30/AUTO-6（第6次改期，发生时间14:45:00/观察14:45:05，历史仍恰好6条）；未做长时压力/多实例并发；优雅 Loader unload 清理路径按 `ctx.effect` 实现，真实 E2E 通过停 Host 后无后续源请求验证进程级清理（未单独断言 unload trace，旧 fixture unload 探针保持通过）。不签独立 PASS。
## 返工更新（2026-12-16，F-110-01 升级基线）

- PR #110 独立审查唯一阻断：base #109 旧 SQLite 升级到含 `source_watermark` 的 head 时，seed 建空表但无基线/回填，已有 sourced 历史的旧库被误当“从未有 sourced 观测”；旧 revision 不同内容可被接受、回退 current。已在同 worktree/branch 本地修复，未 push/改 GitHub。
- 修复（`r101-store.ts`）：seed 在 `BEGIN IMMEDIATE` 内建表前检查 `sqlite_master`/旧行，并新增 STRICT `source_baseline_required(requirement_id PRIMARY KEY, reason TEXT NOT NULL)` 与 `source_schema_meta(key PRIMARY KEY, value TEXT NOT NULL)`。若旧库没有 `source_schema_meta` 水位追踪标记且已有 `event` 历史（`events>0`，包括 base #109 无新表、以及早期候选只遗留空 `source_watermark` 表的情形），持久写入 `source_baseline_required('R-101','legacy-reschedule-history-without-source-watermark')`，不伪造水位；同一事务写 `source_schema_meta('source_watermark','1')` 记录已执行安全迁移。旧库无改期历史（仅有 initial fact/grant、events=0）不设阻断，正常开始追踪首个 sourced 观测；新库正常追踪；标记持久保存在旧库，重开保持。
- 运行时：receipt 精确重放分支仍最前（已提交旧观测 exact replay `ok,replayed:true`，零写/零通知，允许但不构成回退）；随后对任何 sourced read-unit（`sourceRevision` 存在）若存在 `source_baseline_required` 标记，立即 ROLLBACK 返回 `{status:'baseline-required'}`——无论旧 revision 不同内容还是严格更高 revision 均拒绝，不写 fact/event/receipt/basis/time/watermark，不通知、不改 current、不自动解除标记；需使用全新合成 SQLite 库建立可信基线，旧库不删除/不重写/不清空。legacy 无 occurrence 最小 read-unit 与 direct unsourced `applyReschedule` 保持既有兼容：在 baseline-required 库仍可提交日期型变更，但不写 sourced 水位、不清除标记；之后 sourced 更新仍 `baseline-required`。
- 新增集成第6例（`r101-source-chain.test.mjs`）：A）当前库提交 sourced OLD-1 rev7/12-20、OLD-2 rev8/12-22、OLD-4 rev10/12-26 后模拟 #109（仅 DROP 新 `source_watermark`/`source_baseline_required`/`source_schema_meta`，保留 fact/event/receipt/basis/time）→ head 重开：`source_baseline_required=[['R-101',reason]]`、水位空、meta 行存在、fact 仍12-26/events/receipt/basis/time 各3且内容不变；observe 初始 snapshot current12-26/3条；不同内容旧 rev7 `STALE-DIFFERENT-OLD-7` 返回 `baseline-required`，current/事件/receipt/basis/time/水位/标记/版本/observe 事件全部不变；更高 rev11 `NEW-HIGHER-11/12-28` 同样 `baseline-required` 零副作用；旧 OLD-1 精确 receipt replay `ok,replayed:true` 零写/零通知；legacy 无 occurrence date-only 12-30 仍 ok、current12-30/events4、水位仍空、标记仍在；随后 sourced rev12 仍 `baseline-required` 不改 current；关闭再重开标记持久、rev13 仍拒。B）仅有 initial fact/grant 的旧库（events=0）升级后无标记、水位空；首个 sourced rev7 正常 ok 写水位 `[R-101,7,1]`、exact replay ok、同 rev7 不同观测 stale 零回退。C）由早期候选打开过的库（`source_watermark` 空表存在但无 meta/baseline）重开同样进入 baseline-required，高 revision 被拒零写。
- **真实 DSH Host 升级验证**（扩展 `tests/host/dsh-source-sync.mjs`）：同一真实安装 DSH Host/Chrome/正式 `dist/dsh` 上，种子库提交 OLD-1/2/4（12-20/22/26）后 DROP 新三表模拟 #109；以该旧库启动 Host（真实 loopback 源发布更高 rev13/12-31 `UPGRADE-HIGHER-13`，`POLL_MS=120`）→ 新页面显示旧 current12-26、原计划12-18、改期3次；真实自动 poll 收到 `baseline-required`，trace 出现 `WORKNERVE_DSH_SOURCE_READUNIT loopback-http-synthetic-requirements 2026-12-31 2026-12-17T06:45:00Z UPGRADE-HIGHER-13 baseline-required` 与 `WORKNERVE_DSH_SOURCE_POLL retry status=baseline-required`；350ms 多次退避重试期间 snapshot/invalidate 计数不变、UI保持12-26/3条、不显示 UPGRADE/12-31；已认证手动 POST control 返回 http200 `{ok:false,result:{status:'baseline-required'}}`，再等180ms仍无 snapshot/invalidate/UI变化；直接读库 fact `[R-101,12-18,12-26]`、event/receipt/basis/time 各3、`source_watermark=[]`、`source_baseline_required=[['R-101',reason]]`。最终实跑自动 E2E（含正常新库自动同步/重启/并发/升级旧库）exit0，source HTTP page requests 116，trace 无 conflict；输出摘要 `Host on upgraded pre-watermark SQLite with reschedule history persisted baseline-required: auto poll + manual trigger rejected with zero writes/events; legacy UI unchanged.`。
- **定向变异**（恢复/重建后均重跑 PASS）：① 把 seed 写入基线标记 `if (hadEventHistory)` 改为 false（不持久标记）→ 集成第6例失败：实际 marker `[]` vs 预期 `legacy-reschedule-history-without-source-watermark`；② 把运行时 `if (baseline !== undefined)` 改为 false（有标记仍允许 sourced 提交）→ 集成第6例失败：旧 rev7 不同观测返回 `{status:'ok',replayed:false,...}` 而非 `baseline-required`。恢复后 source-chain 6/6 PASS。
- **最终回归**：root tsc exit0；browser tsc exit0；Nx build 4 projects exit0；architecture-check exit0（47 modules/118 edges）；架构测试36/36；`tests/integration/*.test.mjs` **433/433**（432+新增 F-110-01 1）；foundation18/18；handover8/8；governance50/50；harness PASS；Playwright browser21/21；真实 DSH 自动 E2E（含升级旧库场景）、手动 E2E、旧 `dsh-foundation`/`dsh-client-foundation` probes 全部实跑 PASS。改动：`r101-store.ts`、`tests/integration/r101-source-chain.test.mjs`、`tests/host/dsh-source-sync.mjs`、`README.md`、本报告；Host 代码无需改动（已有 trace/backoff/zero-write路径自动正确处理新状态）。
- **残余/边界**：升级策略保守——旧合成库只要有 event 历史又缺水位追踪标记即 baseline-required，不尝试从旧 receipt/evidence 推断或回填历史水位；须新建合成 SQLite 路径；不会自动删除/重写旧库。无 sourced 历史的旧库/新库正常；legacy/direct 兼容边界如上。其余真实企业/Electron/发布、通用调度、多实例/长时压力等原残余不变；不签独立 PASS。结束 SGT 2026-12-16 11:53；用量 Unknown。
## 后续更新（2026-12-16）：临时 profile 手动试用入口、内建合成来源真实 DSH Web 实跑

- 工作区：新隔离 worktree `D:\itemPerson\dsh-worknerve-wt\dsh-trial`，分支 `codex/dsh-trial`，base `d28e0b27fb61f3006ec6fd87d2d614b2f29f6fe6`（含 PR #110）。目标：让另一获准使用者照说明在真实安装 DSH Web 临时 profile 中手动启用/试用/退出，默认内建合成来源不自动轮询，不安装日常配置。
- **试用启动器**（新增 `scripts/trial-dsh-workbench.mjs`，根脚本 `trial:dsh-workbench`）：仅 Node 内置模块，无新依赖。要求已 `pnpm install --frozen-lockfile && pnpm build`（检查 `packages/dsh-plugin/dist/dsh` 正式构建产物，缺失则提示并退出1）；从运营者 env `WORKNERVE_DSH_DESKTOP_ROOT`（已验证 `D:\tools\dsh`）启动实际安装 `DeepSeek Harness.exe` 的 DSH Web Host（`--profile worknerve-trial --host 127.0.0.1 --port 0 --no-open`）。默认在系统临时目录创建独立 DSH_HOME/profile（复制正式 dist/dsh + 必要 Cordis/package 配置），或 `--state <目录>` 使用显式隔离目录（非空且无 WorkNerve trial 标记则拒绝）；只设置自有 `DSH_HOME`/`TEMP`/`WORKNERVE_DSH_WORKBENCH_DB`，显式不继承 `WORKNERVE_DSH_SYNTHETIC_SOURCE_URL`/`POLL_MS`，默认内建手动合成来源、无外部 URL、无自动 poll。打印隔离状态目录、合成 SQLite 路径、含端口/临时凭据的试用 URL、进入/操作/退出说明；可选 `WORKNERVE_DSH_WORKBENCH_TRACE=1` 仅转发固定 `WORKNERVE_DSH_*` 状态行（不含 URL/凭据）。退出支持 stdin `q`/`quit`/`exit` 回车或 Ctrl+C/SIGINT/SIGTERM，只停止自己 spawn 的 Host；默认自动临时目录在退出时清理（`--keep-state` 保留并用打印的 `--state` 续用），显式 `--state` 目录退出后保留供同目录重启继续，不触碰日常 DSH_HOME/profile、不杀其他 DSH。`--help` 可用；`node scripts/trial-dsh-workbench.mjs --help` 实际运行显示用法。
- **内建 provider 小调整**（`packages/dsh-plugin/src/backend/synthetic-source.ts`）：默认 basis（未显式传 basis 时）`version = revision`（内建序列对应 7/8/9/10，与来源页 revision 一致）且 `observedAt = occurredAt + 5s`（来源观测与发生时刻可区分）；显式 basis 参数路径不变。该产品代码小改已跑完整回归。
- **默认内建 provider 真实 DSH Web E2E**（新增 `tests/host/dsh-workbench-builtin.mjs`，根脚本 `test:host:workbench-builtin`）：实际 spawn `scripts/trial-dsh-workbench.mjs`（不另造测试 profile，且 env 显式删除外部 URL/POLL），通过打印 URL 用 Chrome Playwright 打开真实安装 Desktop `0.3.0-rc.2`（Cordis4.2.0）DSH Web：
  - 显式 `--state <scratch>/trial-state`：打开页面“继续”预览提示→点击 `WorkNerve 需求工作台`；初始共享日历 R-101 原计划 12-18、下一节点 Verification 12-20；详情原/当前均 12-18、证据 V1/V2。
  - **不点来源按钮等待 2.2s（> 外部默认 1500ms 轮询间隔）**：trace 仅 `WORKNERVE_DSH_SOURCE_POLL_CONFIG mode=builtin-manual pollMs=0`、无任何 `WORKNERVE_DSH_SOURCE_READUNIT`；详情仍 current12-18，直读临时 SQLite fact `[R-101,12-18]`、events=0、watermark=[]。证明未设外部 URL 时内建 provider 不被自动轮询。
  - 点击面板内建按钮 `模拟来源改期到 2026-12-20`：UI 经真实 applyReadUnit→store watch→observe Snapshot 更新 current12-20/历史1/日历12-20当前；trace `WORKNERVE_DSH_SOURCE_READUNIT builtin-synthetic-requirements 2026-12-20 2026-12-15T02:30:00Z SYN-R101-2026-12-20 ok`；依据1发生时间 `2026-12-15 10:30:00`（Asia/Singapore）、证据观察 `2026-12-18 09:00:00/09:05:00`、来源依据 label `合成需求源改期到 2026-12-20`/source `worknerve-synthetic-requirements`/版本7/观察 `2026-12-15 10:30:05`。再点 `…2026-12-22`：current12-22/历史2/日历12-22当前/原计划保持12-18，依据2发生 `14:45:00`、来源版本8/观察 `14:45:05`；trace `... 2026-12-22 2026-12-15T06:45:00Z SYN-R101-2026-12-22 ok`；直读库 fact current12-22、events2、watermark `[R-101,8,2]`、basis `['SYN-R101-2026-12-20','SYN-R101-2026-12-22']`。关闭面板→重开仍12-22/历史2。
  - `q` 退出：trial 打印保留 `--state` 目录，Host 停止（对打印 URL origin fetch 失败），目录仍存在。同 `--state` 重启 trial 新 URL 新页面：读回 current12-22/历史2/原计划12-18；点击 `模拟来源改期到 2026-12-24`→current12-24/历史3，依据3发生 `2026-12-16 10:30:00`、来源版本9/观察 `10:30:05`，trace `... 2026-12-24 2026-12-16T02:30:00Z SYN-R101-2026-12-24 ok`；再点 `…2026-12-26`→current12-26/历史4/日历12-26当前/原计划12-18，依据4发生 `14:45:00`、来源版本10/观察 `14:45:05`，trace `... 2026-12-26 2026-12-16T06:45:00Z SYN-R101-2026-12-26 ok`；直读库 fact current12-26、events4、watermark `[R-101,10,4]`、basis 四条 `SYN-R101-2026-12-20/22/24/26`；关闭重开仍12-26/历史4。`q` 退出 Host 停止、显式目录保留。
  - 无 `--state` 默认自动临时试用：trial 启动真实 DSH Web 并打印 URL/状态目录，Chrome 打开可见 WorkNerve 入口及初始 R-101 原计划12-18；`q` 退出打印 `已清理自动创建的临时状态目录`，状态目录实际不存在、Host 停止。无残留 trial 进程/临时目录。
  - 实跑输出：`Trial launcher started real installed DSH Web (explicit state, built-in manual provider).` / `Built-in provider did not auto-advance after 2.2s (>1500ms default poll interval); current stayed 12-18, events=0, no SOURCE_READUNIT trace.` / `Trial launcher q exit stopped its DSH Host and retained explicit --state directory for restart.` / `Trial restart on same --state continued built-in manual updates 12-24 -> 12-26; current/history/basis/revision 9/10 persisted.` / `Default auto-temp trial launcher loaded DSH Web, printed URL/state, stopped its Host and removed its own temp state on q exit.` / `DSH Web built-in manual provider journey passed via trial launcher: 12-18 -> 12-20 -> 12-22 -> restart -> 12-24 -> 12-26, rev7..10, no auto-poll.` exit0；trace 含四条 builtin SOURCE_READUNIT，无 `SOURCE_POLL retry/ok`。
- **Runbook 短更新**：`packages/dsh-plugin/README.md` 新增“手动试用：临时 profile 启动真实 DSH Web（不安装到日常配置）”章节：Windows 11/Node26+/pnpm/`D:\tools\dsh`（实测 Desktop 0.3.0-rc.2/Cordis4.2.0 DSH Web，不外推 Electron/其他版本）、PowerShell 安装/构建/启动命令、临时目录与不触碰日常配置说明、进入/操作/重启继续/撤权恢复/退出清理/Ctrl+C/`--state`/`--keep-state`、外部自动同步与旧库升级注意、证据与限制（无真实第二用户反馈/满意度、仅合成数据临时 profile、非真实企业/凭据/外网/身份 IPC/发布；多需求多用户/真实 Adapter 等未做）。
- **最终回归（因产品 synthetic-source 小改，全部重跑）**：root tsc exit0；browser tsc exit0；Nx build 4 projects exit0；architecture-check exit0（47 modules/118 edges）；架构测试36/36；`tests/integration/*.test.mjs` **433/433**；foundation18/18；handover8/8；governance50/50；harness PASS；Playwright browser21/21；真实 DSH 新 `dsh-workbench-builtin.mjs` 与旧 `dsh-source-sync.mjs`、`dsh-workbench.mjs`、`dsh-foundation.mjs`、`dsh-client-foundation.mjs` 全部实跑 PASS。改动：`scripts/trial-dsh-workbench.mjs`、`tests/host/dsh-workbench-builtin.mjs`、`packages/dsh-plugin/src/backend/synthetic-source.ts`、`packages/dsh-plugin/README.md`、根 `package.json` 两脚本（无新依赖/锁）、本报告。未签完整产品/阶段验收/另一用户试用；待 lead 按产品代码小改与试用路径评估是否需要独立复审。
## 后续更新（2026-12-16）：Atlas 正式工作台 UI 重做（真实 DSH 主面板）

- 工作区：新隔离 worktree `D:\itemPerson\dsh-worknerve-wt\atlas-workbench-ui`，分支 `codex/atlas-workbench-ui`，base `f85cab3a818316f785ed6235a34134a34c141ed9`。用户直接反馈旧绿色悬浮按钮+右侧窄抽屉+小月历“完全不是我想要的”，本轮按冻结 `baseline/DSH-Handoff-4.5.6` 设计语言/参考图与 DD-09 重做正式 Atlas 工作台；不再小修小补/换配色，不再使用 `shell.overlay`。后端/store/契约不改（复用 #108/#110 正式来源链、水位、自动同步、撤权）。仅临时 profile + DSH Desktop 0.3.0-rc.2/Cordis4.2.0 DSH Web，不发布/不改日常配置/不动冻结原件。
- 正式 DSH 入口（`packages/dsh-plugin/src/client/workbench.ts` 重写，36 行）：`inject: ['slots','layout']`；`ctx.slots.inject('main', () => ctx.slots.register({name:'main', key:'worknerve'}, AtlasWorkbench))` + `ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({name:'sidebar.panellist', id:'worknerve', order:20, label:()=> '需求动态'}, WorkbenchIcon))`。真实 DSH 左侧栏原生 global panel entry“需求动态”带图标/选中态 `aria-current=page`，点击后由宿主 `ctx.layout.selectPanel('worknerve')` 渲染到中央 keyed main region，占满主区域且 DSH 外壳仍在；切到原生“自动化任务”再回“需求动态”会卸载/重挂载主面板并重读持久视图（验证 app 卸载、重进、Inspector 默认关闭、数据保留）。无旧 overlay pill/dialog。
- Atlas 前端模块（`packages/dsh-plugin/src/client/atlas/`，纯 TS + React createElement，无新依赖/外网字体图标）：`tokens.ts` 语义 CSS variables Light/Dark（shell/canvas/header/index/inspector/ink/text/muted/dim/border/hair/grid/weekend/hover/selected/accent/actual/plan/activebg/risk/live/today/deadline/signal…），`workspace.ts` 固定索引/时间画布/语义标签与响应式（命名容器 `atlas-app`），`overlays.ts` Inspector/popover/搜索样式，`model.ts` 日期域/刻度/相机/自适应/统计/标签宽度几何，`Chrome.ts` 48px 顶栏（品牌/搜索 Ctrl+K/合成数据 badge popover/实时状态/主题）、76px 标题真实摘要、43px 工具栏（日期前后/今天/适配/缩放±/密度舒适120·紧凑96/生命周期未归档·已完成历史/真实 notice）、33px 图例；`IndexPane.ts` 316px 默认可拖拽调宽索引（240–420），固定行高、标题两行、当前阶段/ID、下一节点/真实倒计时、改期事实入口；`Timeline.ts` 共享日期坐标画布/全高网格周末今日线，SVG 实际·当前实线 vs 后续计划虚线、空心计划节点、原计划/中间/当前计划旗标、按真实 occurredAt 业务日期锚定的改期次级事件轨（>2 次改期按日期合并为静态 `改期 ×N · MM-DD`，点击定位 Inspector；无动画假需求）；`Inspector.ts` 默认关闭、宽主区 inline 410px / 容器 <1000px 覆盖抽屉，按需求/节点/改期/证据重组（身份状态→下一节点→原/当前计划→本次变化焦点→发生时间/来源 basis→阶段/改期历史/获准证据/观察质量），不伪造实际发生时间/人员/因果/进度；`WorkbenchApp.ts` 真实 Host 认证读取 + observe Snapshot SSE（generation/closedByObserve 围栏）、选中对象更新保留、Esc/X 关闭恢复焦点与原相机（打开 inline Inspector 时临时自适应 overview 相机，关闭恢复用户 60px/日）、指针拖拽平移、日期轴/ Ctrl+滚轮锚定缩放、Shift+滚轮横移、搜索/命令面板、主题、合成数据 popover 内改期/撤权/恢复/重连仍走原 `/control` 正式链。
- 按 lead 实际观察修正：① 右缘裁切：轴刻度仅渲染完整位于 plot 的 tick（边界半字不再出现）；月份/今日标签/计划旗标/节点标签/改期事件按实际估算宽度钳制在 plot 内，节点标签仅移位文字不移动真实日期锚点；节点全名/日期按相邻节点间距做语义适配（不够时保留真实名称、日期由轴/旗标/Inspector 承担）；>2 改期按业务日期聚合 `改期 ×N` 双车道防重叠；Inspector 打开时右边界对齐真实最新日期（四改期时可见 current 12-26）；修复 `@container atlas-app` 命名容器使窄屏索引/工具栏/覆盖 Inspector 真正生效；② Inspector 顶部改为“下一节点 · Verification”，不再重复；③ 单条 R-101 保持诚实空白，画布用全高日期网格/周末/今天线与安静观察提示，不填假需求/人员/进度；④ 实测初始/改期后/Inspector/dark/1920/窄屏均无控制台错误、无可见裁切/重叠。
- 真实 DSH Web 截图（`.nx/atlas/`，真实安装 DSH Web 临时 profile + Chrome，非 mock/非 standalone）：`atlas-initial-1440.png`、`atlas-rescheduled-closed-1440.png`、`atlas-inspector-rescheduled-1440.png`、`atlas-change-inspector-1440.png`、`atlas-inspector-4-changes-1440.png`、`atlas-after-restart-1440.png`、`atlas-search-1440.png`、`atlas-dark-1440.png`、`atlas-initial-1920.png`、`atlas-inspector-1920.png`、`atlas-narrow-inspector-1100.png`（窄屏 Inspector 覆盖式，时间轴宽度不变）。
- 真实 E2E 更新（三套全部通过新主面板，无弱化功能断言；新增 `tests/host/atlas-ui-helpers.mjs`）：① `dsh-workbench-builtin.mjs`（trial 默认内建）驱动真实 trial：原生侧栏进入→初始真实摘要/节点/证据→Inspector 四类对象（requirement/node/change/evidence）→Ctrl+K 搜索→缩放/今天/适配/密度/主题/生命周期历史→Esc/关闭恢复焦点与60px相机→2.2s 不自动轮询（trace 仅 builtin-manual pollMs=0，无 SOURCE_READUNIT，events=0）→popover 内建 12-20/22→重开→重启 trial 同 state 12-24/26→重开；含 1440/1920/窄屏几何防裁切/防重叠断言（tick/flag/node/event 边界与两两相交、app overflow）、reduced-motion 压制当前光环动效断言、默认自动临时 trial 加载+清理。② `dsh-workbench.mjs`（手动外部 loopback，POLL_MS=0）重写为 native 主面板/Inspector：匿名拒绝、初始证据、外部两次更新+来源 basis、原生切到“自动化任务”再回、延迟旧响应期间真实撤权清屏/旧响应不重显、恢复授权+重连新基线、Host 重启同 SQLite、12-24/26 首次 ok、键序变体重放 `replayed:true` 无 snapshot/invalidate/当前回退；trace 全部保持通过。③ `dsh-source-sync.mjs`（外部自动 poll+升级旧库）重写为 Atlas Inspector：后台自动 12-20→12-22 无任何按钮点击、idle 重放无事件、stale 旧 revision 不提交不回退、源 503 恢复、Host 重启后自动到12-28、并发 single-flight 同一 token/一次两页提交、旧库升级 `baseline-required` 零写零通知；trace markers 无 conflict。`scripts/trial-dsh-workbench.mjs` 打印说明与 `packages/dsh-plugin/README.md` runbook 更新为“DSH 侧栏需求动态→Atlas 主面板/Inspector→顶栏合成数据 popover→退出清理”，保留外部自动同步/旧库升级/限制说明。
- 最终回归：root tsc exit0；browser tsc exit0；Nx build 4 projects exit0；architecture-check exit0（58 modules / 140 declared edges）；架构测试36/36；`tests/integration/*.test.mjs` 433/433；foundation18/18；handover8/8；governance50/50；harness PASS；Playwright browser21/21；真实 DSH `dsh-workbench-builtin.mjs`、`dsh-workbench.mjs`、`dsh-source-sync.mjs` 全部实跑 PASS；旧 `dsh-foundation.mjs`、`dsh-client-foundation.mjs` probes PASS。未改后端/契约/依赖/锁/CI/冻结原件/根配置。
- 残余/边界：仅一条合成 R-101，不造假其他需求/人员/进度；未完成完整 P2 手势（物理触控板深入/宽容返回/反向镜头/惯性等）与系统层/跨层空间、多需求/多用户/真实 Adapter、真实企业/凭据/外网/真实身份 IPC/发布、Electron 独立形态；未做独立 UI/UX 验收/阶段验收；主面板原生切换卸载已验证，产品插件整体 unload 的 slot 清理沿用同一 `slots.inject/register` 机制（旧 fixture unload probe通过），未单独对正式产品插件做 loader remove trace；待 lead 按客户端大改安排独立 UI/UX 审查。结束 SGT 2026-12-16 14:40；用量 Unknown。
### Lead 复核补修：四改期视口必须覆盖全部真实计划/改期边界（2026-12-16 14:48 SGT）

- Lead 实际看到旧截图 `atlas-inspector-4-changes-1440.png` 在两次更新后 Inspector 相机仍停在旧的今日居中/旧域宽，数据从 17 天域扩到 21 天域时未重算，视口只到 12-24/25、没有当前计划 12-26 旗标。已修：
  - `Domain` 保留真实数据边界 `dataMinDay/dataMaxDay/dataMinDate/dataMaxDate`（不含展示 padding）；`coversKnownBoundaries()` 检查视口是否完整覆盖真实首末边界。`defaultCamera()` 若首选今日居中 60px/日会让最新真实计划出界（四改期时 12-26 超出 844px plot），自动改用 `fitCamera()` 覆盖完整真实范围（1440 闭 Inspector 四改期约 40px/日；1920 约 64px/日，仍保留真实节点全名/日期标签）。
  - `inspectorInlineCamera()`：两改期保持 34px/日 overview（右对齐已知边界，真实 Design12-10..当前12-22 全可见）；四改期按真实跨度+两侧呼吸空间重算密度（1440 Inspector 约 26px/日，居中覆盖真实 Design12-10..当前12-26；1920 Inspector 约 44px/日覆盖全 21 天域），不再停在旧 34px 视口。极端低密度 `<30px/日` 进入 micro-overview：保留所有真实节点 glyph/按钮与 aria-label/title、轴/旗标/事件/Inspector 全部真实日期与身份，但只打印 current 阶段文字标签，避免名称相互重叠；overview 阈值调整到 `<48px/日` 使 1920 Inspector 也用克制的名称/边界呈现。
  - `WorkbenchApp` 相机 effect：inline Inspector 打开期间若 Snapshot 扩展 domain，会重新应用 `inspectorInlineCamera()` 覆盖新边界；关闭 Inspector 时仅当保存的用户相机仍覆盖全部真实边界才恢复，否则回到新 domain 的默认/全边界 fit（保留两改期的用户 60px/日恢复行为）。`fitAll` 用真实 plot 宽度 fit 全部 padding 域，覆盖全部真实边界。
  - `axisTicks()` 强制包含 `dataMinDay`/`dataMaxDay`，四改期 overview 显式出现 12-26 刻度（并保证边缘刻度完整）；`data-atlas-zoom` overview 阈值与 Timeline 同步为 48。
  - `atlas-inspector-4-changes-1440.png` 与 `atlas-after-restart-1440.png` 更新为：轴 `10…16…25 26`、`原计划 12-18` 与 `当前计划 12-26` 旗标完整在 plot 内、`改期×2·12-15/12-16` 两条次级轨完整、四个真实节点 glyph 全可见、当前阶段 Implementation 文字标签；新增 `atlas-rescheduled-4-changes-closed-1440.png`（闭 Inspector 四改期初始/恢复视图，40px/日，轴 8..28、当前12-26、全部节点名称与事件均在 plot 内）与 `atlas-inspector-4-changes-1920.png`（1920×1080 四改期 Inspector overview，全节点名称/旗标/事件/轴 8..28 含 12-26 完整）。两改期 Inspector 截图同步更新且无焦点蓝环；四改期 Inspector 截图与 after-restart 截图改用鼠标点击顶栏“合成数据”关闭 popover，截图中不再保留键盘 focus ring（Esc 关闭仍有 E2E 覆盖）。
- E2E 新增 `assertKnownBoundariesVisible(app,label)`：逐个断言四真实节点按钮、原计划12-18/当前计划12-26旗标、两个改期 cluster、最新轴刻度12-26都完整位于真实 canvas plot 内。已调用并通过于：四改期 Inspector overview 1440、四改期关闭 Inspector 后初始恢复视图 1440、显式 `适配` 后 1440、重开页面后四改期 Inspector overview 1440、四改期 Inspector overview 1920；几何 `assertAtlasGeometry` 继续断言无边界裁切/两两重叠/app overflow。另修复命名容器后窄屏/工具栏/覆盖 Inspector；两改期 Inspector 1920 截图仍为 `atlas-inspector-1920.png`（完整清晰）。
- 复跑结果：builtin trial E2E PASS（含新边界可见断言与1920四改期几何）；手动外部 E2E PASS；自动 source-sync+升级库 E2E PASS；root tsc/browser tsc exit0；architecture-check 58 modules/140 edges exit0；架构测试36/36；integration433/433。最终 HEAD 以本次 amend 后的提交为准并在给 lead 的回报中列明；结束 SGT 约 2026-12-16 14:49；用量 Unknown。