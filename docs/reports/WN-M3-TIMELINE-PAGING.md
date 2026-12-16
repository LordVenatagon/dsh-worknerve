# WorkNerve #68(b) · 时间轴列表有界续页 · 实施与验证报告

## 任务、授权、基准与候选状态

- 任务：`WN-M3-ATLAS-TIMELINE` / [#68](https://github.com/LordVenatagon/dsh-worknerve/issues/68) 后置项 **(b) 时间轴列表有界续页**，父目标 [#2 需求工作台](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。本轮仅做 (b)，不混入 (a) #64/#65 push/Delta、(d) 注入源 revision fence 或真实宿主/企业接入。
- 授权依据：协调者 `lead` 本轮明确分配（2026-12-16 09:30 SGT）；维护者“没有完成的点正常推进 彻底完成并验证完了就合并到main”；常设阶段接续 `WN-STAGE-CONTINUE-20261215-r1` 与连续交付规则。仅公开合成数据、真实本地 runtime/store 与合成浏览器 harness。
- 执行身份：单一实施写入会话 `atlas-timeline-implementer`；沿用任务 #68 / 实施角色；新隔离 worktree `D:\itemPerson\dsh-worknerve-wt\m3-timeline-paging`，分支 `codex/m3-timeline-paging`。未创建子 Agent，未 push/改 GitHub、未动其他工作区。草稿/新 PR 编号本轮未由实施会话创建或查询（**Unknown**；由 lead 统一更新）。
- 起始基准：`main` = `413e50924d46f0ae84f12a3876c09a6c4d37aa9b`（含 #101/#102；clean）。
- 本地分步提交：
  - `8bd63794861121507258a1bba254b7b6f42698b5` — `feat(m3): add purpose-bound bounded timeline list continuation (#68b)`：公共契约、独立 `timeline-paging` 纯 pager、composition/capability 装配、契约 README。
  - `e2fa68e29a7a1ae254f18c78d2dc658c74f05147` — `test(m3): cover timeline paging backend bounds and browser load-more flows (#68b)`：大世界/时钟/控制 fixture、10 个后端续页集成用例、6 个新浏览器用例、UI 续页与合成桥持久句柄。
  - 首版候选 head `da4cd55c6108fc45529c391015aba6c64a90290b`（PR #104）被第一轮独立复核判 **NEEDS_REVISION**（F1 High/Blocker、F2 Medium、F3 Medium、F4 Low）；以下整改提交位于其后，均为本地提交（未 push/未合入 main）。
  - `5a449f7727931c44f3ce700a735583079a037ba6` — `fix(m3): propagate timeline pager fence to whole handle and probe baseline without minting tokens (#104 F1-F3)`：pager latch 通过 `onFence` 回写 whole-handle `timelineFenced` 并关闭 pager；后台版本探测改走不铸造 token 的 legacy unpaged 读（合成桥新增 header 区分）。
  - `fix(m3): hold and re-probe visible SSE during in-flight continuation (#104 F2)`：UI 在 continuations in-flight 期间收到 SSE 不再丢弃，标记 pending，旧响应结束后丢弃旧页并按新授权基线探测/重置第一页。
  - `test(m3): cover whole-handle fence, in-flight SSE races and hidden-storm continuation (#104 F1-F4)`：新增 F1 注入+受管真实 SQLite/WAL 混合路径回归、F2/F3 真实 Chrome 回归、F4 断言；旧断言/计数按实跑更新。
  - `docs(m3): record #104 first-round review remediation (F1-F4)`：本报告更新。
  - 整改后最终候选 head = 包含本报告的 `codex/m3-timeline-paging` 提交；精确 SHA 以交付回执和 `git rev-parse HEAD` 为准（未 push/未合入 main；lead 将更新评审工作区后独立复验）。
- 状态：**review-ready / 第一轮整改候选**。第一轮独立复核为 NEEDS_REVISION；本报告仅记录实施方整改与自测证据，**整改后的独立复验待未参与实施的新上下文执行；本报告不签 PASS、不宣称完整 #68/P2/FR13/M3 阶段或产品验收**。#68 因其他后置 (a)/(d) 等仍保持 Open。

## 第一轮独立复核与整改（#104 F1–F4，保留历史）

**第一轮独立复核（非实施者，绑定 base `413e50924d46f0ae84f12a3876c09a6c4d37aa9b` / 首版 head `da4cd55c6108fc45529c391015aba6c64a90290b`，PR #104）：** 复核实跑确认 root/browser typecheck PASS、Nx 无缓存 build 4 projects PASS、timeline 22/22、完整集成 422/422、架构 44 modules/112 edges + 架构测试 36/36、foundation 18 + handover 8 + governance 49 + harness PASS、真实 Chrome 158.0.8127.109 Playwright 16/16 PASS、独立后端约 4 万断言/48 组页大小预算拼接 == unpaged PASS、旧 timeline purpose isolation 更新合理、`continuation.ts`/`requirements.read` 零改动；但发现以下待整改项。以下逐项整改均已实跑：

| Finding | 首版缺陷/根因 | 整改（已实跑） | 回归证据 |
| --- | --- | --- | --- |
| **F1 High/Blocker** | 授权句柄栅栏分裂：`timeline-paging.ts` 的 `latch()` 只设 pager 局部 fenced；`composition.ts` 的 paged wrapper 未回写 `timelineFenced`，legacy 无分页 list/detail 仍可复活。混合路径 paged ok→revoke→paged unavailable→grant 后同旧 handle legacy list/detail 读取新基线（注入 A/B 与受管真实 SQLite/WAL 均可复现）。 | `TimelinePagerOptions` 增加 `onFence?: () => void`；`latch()` 同步调用回调。`composition.ts` 创建 pager 时传 `onFence: () => { timelineFenced = true; timelinePager?.close(); }`；paged/unpaged 观察撤权/授权丢失/缺失可信 revision 均置位同一 whole-handle fence，legacy list/detail 与 paged 共用 `timelineFenced`，旧 handle 重授权后全部拒绝；新 handle 才读新基线。反向顺序（unpaged 观察撤权→grant）也关闭 pager/fence。受管 R-101 以 store `contextReadable/contextRevision` 为权威；注入源以 `mayRead/authorize/contextRevision` 为准。 | 新增 2 个集成用例：注入大世界 A（paged 首链→revoke→paged unavailable→grant→旧 handle legacy list/detail/paged/旧 token 全 unavailable，新 handle list/detail/paged ok）；B（active paged→revoke→completed paged unavailable→grant→旧 handle legacy list/detail/paged unavailable，新 handle ok）；反向顺序 A（unpaged 观察撤权→grant→旧 handle paged/unpaged/detail 全 unavailable，新 handle ok）。受管真实 SQLite/WAL：同 handle paged ok→真实 #49 改期→paged ok→`r101().revoke('A')`→paged unavailable→`r101().grant('A')` ok→旧 handle legacy list/detail/paged/completed 全 unavailable，新 handle paged/list/detail ok 且看到改期后当前 12-20；再 revoke（fresh handle 经 unpaged 观察）→grant→同 fresh handle paged/list/detail 全 unavailable，最新 handle ok。正常同 handle 多页/改期重取仍 ok（既有测试）。 |
| **F2 Medium** | 后台可见 SSE 在“继续加载”in-flight 时被 `app.tsx` 的 `loadMoreInFlightRef` 直接丢弃且不排队；旧页响应随后追加成旧基线 100 行、旧标题，无刷新请求。 | `pendingRefreshRef` 排队：`runBackgroundRefresh` 在 `loadMoreInFlightRef.current` 时仅置 pending 并返回；`loadMore` 在旧响应到达后若 pending 为真，丢弃旧页（不追加）、复位 loading 状态、立即调用背景探测/刷新；背景刷新先做不铸造 token 的 unpaged 基线探测，发现可见 version 变化后请求新基线 paged 第一页并重置列表、焦点/滚动保持；隐藏未变则忽略。撤权/关闭/新读/取消清 pending；撤权立即 abort 清屏；过期在服务端 TTL 校验后返回 cursor-invalid 清页提示。 | 新增真实 Chrome 回归 3 例：F2 visible SSE（`route.fetch` 先取旧基线第2页并挂起→A 可见更新 `LA-0001` title `Visible update arriving during in-flight continuation` SSE→放行旧响应：最终重置为新基线第1页50行、新标题、无 `LA-0051`、`continue` 按钮 `aria-busy=false`、分页状态已显示50/预算450，并可继续到新基线100行 `LA-0100`；不再追加成旧基线100行）；F2 revoke race（continuation 在途→revoke A：立即清0/alert/disabled，放行迟到响应后仍0、无继续按钮、状态不可用）；F2 expired race（continuation 到达服务端前 advanceClock 60001ms→放行：状态“续页已失效，请重新读取”，行数0，令牌失效说明）。 |
| **F3 Medium** | 64 次仅隐藏更新（SSE 同 version 被 UI 忽略）每次后台刷新都在同 handle 铸造首链 token，占满 `maxTokens=64` 后逐出用户当前续页 token，点击继续得到 cursor-invalid 清0。 | 后台版本探测改为 legacy unpaged 完整授权读（不经过 pager，不铸造/占用/驱逐 token registry）；只有探测到可见 version 变化时才请求一次新基线 paged 第一页并重置。合成浏览器桥用 `X-Worknerve-Timeline-Unpaged: 1` 头区分后台探测与 UI 分页首查（URL 保持 `?subject=A` 兼容旧路由），探测请求调用 `view.query({capability,lifecycle})` 非分页；UI 首查/继续加载仍走 paged 契约。Token registry 仍由 maxTokens=64 有界（驱逐测试保留），不泄漏/不无限增长。 | 新增真实 Chrome 回归：大世界首链50行→连续 64 次后台仅隐藏 `LH-001` 更新（每例等待后台探测响应，计数≥64）→用户点击继续加载成功追加到100行（`LA-0100`）、状态仍“读取完成”，未 cursor-invalid 清0；随后可见更新 `LA-0001` 仍正确重置为新基线第一页50行新标题、预算450。新增后端回归：同 handle 首链 token→80 次 unpaged 基线探测（每次伴随隐藏 `LH-001` 更新，版本不变、probe 无 page）→原 continuation 仍有效追加到 `LA-0051..LA-0100`、remaining400/hasMore true；随后可见 `LA-0001` 更新使该后继 token cursor-invalid、新首链版本变化且标题更新。 |
| **F4 Low** | 报告 :90 称“指纹不符会清旧 chain token”与实现不符；实测不符请求虽 cursor-invalid，但原合法 token 随后仍 ok。 | **选择文档+断言一致（不改变实现语义）**：指纹/绑定不符请求仅被拒绝（`cursor-invalid`），不消耗、不撤销原合法 token/chain；原 token 仍可继续使用（避免恶意错配请求拒绝服务合法续页）。契约 README 与报告错误矩阵已改写明确该语义。 | 集成 token binding 用例新增 F4 断言：首链合法 token `ownedToken`→用改 pageSize=2/maxItems=6/completed 的请求均 cursor-invalid→随后用原 `{pageSize:1,maxItems:5,continuation:ownedToken}` 仍 ok 得 R-103、remainingBudget 3。 |

**文案与事实更正：**

- 首版 PR body 中“两次真实改期后 paged”与首版报告/复核仅一次不符：本次在受管真实 R-101 paged 用例实际补足**两次** `applyReschedule`（12-18→12-20→12-22，带两次 occurredAt），同一 handle 每次改期后 paged 查询验证新 version/current/两次 changes/quality complete；F1 受管混合路径用例另验证一次改期后的 paged 基线。报告统一如实记录：受管 paged 常规用例现为两次真实改期；F1 受管 fence 用例一次改期。
- **真实 Chrome 证据边界**：本轮全部 Playwright（20 例）运行于合成 `fixtureBridge`（注入 `ports.timeline` 的合成世界 + 合成 SSE/控制端点），**不是真实受管 R-101 宿主 E2E**；受管默认 R-101 路径证据来自真实 `createManagedBackendRuntime({r101DatabasePath})` 临时 SQLite/WAL 的集成测试（含 F1 混合 fence/改期）。不宣称浏览器覆盖真实受管 store 分支或真实 DSH 宿主。
- 旧首版报告中的 22/22、422/422、16/16 等计数为第一轮候选历史记录，已被下方整改后实测计数（25/25、425/425、20/20）取代；文件计数 architecture 仍为 44 modules / 112 edges。

## 原目标与本次交付

首版 #68 的 `workbench.timeline.read` 为独立只读 query，任何 `pageSize/maxItems/filter/sort/continuation` 被拒，合成世界 ≤10 条；复核裁定把未接 #62 续页列为后置项，并给出触发条件：>10/500 行、全量验收或真实接入前必须接入有界 continuation 与 UI 续页。本次在**不修改 #62 `requirements.read` 分页实现/语义/回归**的前提下，为时间轴 lifecycle 列表新增独立 purpose 的有界续页，解除该触发条件：

1. **独立契约与 pager**：
   - `packages/contracts/src/view.ts`：新增 `TimelinePageLimitation`、`TimelinePage`；`WorkbenchTimelineResult` 的 `ok` 增加可选 `page`，错误联合增加 `cursor-invalid`。未分页 legacy 调用结果不含 `page`，形状保持。
   - 新增 `packages/worknerve/src/domains/perception/timeline-paging.ts`：`TIMELINE_CONTINUATION_LIMITS`、`createTimelinePager`、`isTimelinePagedRequest`、`TimelinePagingPolicy`、`TimelinePagingBinding`。独立 purpose `workbench.timeline.read`、独立 token 前缀 `tlp1.`、独立每 handle registry；不读取/复用 #62 `rq1.` registry，不把时间轴 DTO 塞入 `RequirementView`。
   - `packages/worknerve/src/domains/perception/timeline.ts`：`RequirementTimelineSource` 增加可选 `authorize?(subject)`，供注入源在 completed/空集链上也 fail closed。
   - `packages/worknerve/src/capabilities/index.ts`：`options.timeline.paged` 加法端口；`workbench.timeline.read` 仅在 lifecycle 列表且无 `requirementId/filter/sort` 时分派 pager；单目标详情继续非分页；非法组合 `invalid-request`。`requirements.read` 路由与 `continuation.ts` **零改动**。
   - `packages/worknerve/src/composition/index.ts`：为每个打开的 view handle 惰性创建独立 `TimelinePager`（受管 R-101 默认 runtime 与注入源 fixture 两分支均接通）；provider 每次重新执行既有授权裁剪→`projectRequirementTimeline` 得到完整基线；policy 使用受管 `store.contextReadable`/`contextRevision`（含可选外部 access）或注入源 `mayRead/authorize/access.contextRevision`；生成关闭时释放/清空 token；既有 `timelineDelivered` fence 保留并改为累积（不遗忘先前已交付 id）。
   - `packages/contracts/README.md`：记录 #68b 契约、边界/错误语义与本地安全界。
2. **合成大世界与控制**（`tests/fixtures/timeline.mjs`，默认小世界不变）：
   - 新增 `world:'large'`：998 条合成记录——498 active（`LA-0001..LA-0498`，含首条多节点/证据/改期、每 100 条改期、末条 partial 零节点）+ 500 completed（`LC-0001..LC-0500`，每 100 条改期）+ 3 条仅 B 获准、对 A 隐藏的 `LH-001..003`。A 授权 998 条，B 仅 3 条隐藏记录。
   - 控制：`world/reset/revoke/grant/coverage/update`（`update` 支持 `silent:true` 不发送 SSE 失效提示）、`advanceClock(ms)` 供 TTL 合成测试、`ports.clock`；授权 revision 仅在 grant/revoke/reset/world 等授权代际变化时递增，内容更新（包括隐藏更新）不 bump，由 pager 完整授权基线比对判定。
   - `RequirementTimelineSource.authorize` 在 fixture 上按 subject 当前 grant 数量判定。
3. **浏览器真实消费**（`tests/harness/browser/app.tsx`、`style.css`、`vite.config.mts`）：
   - UI 时间轴列表首查与“继续加载”走有界分页；小世界行为/旧 URL/旧测试保持兼容（首查 URL 仍为 `?subject=A` / `?subject=A&scope=completed`，continuation 页追加 `&continuation=...`）。
   - 合成 Vite bridge 为每个浏览器 subject 维持一个持久授权 `ViewClient` handle（token 存在该 handle 的 pager）；`reset/world/revoke/grant/close` 退役旧 handle，模拟真实会话在重授权/换世界后需新 handle。Bridge 对 lifecycle 列表调用真实 `view.query({capability:'workbench.timeline.read', pageSize, maxItems, continuation?})`；单目标 `id` 仍非分页。
   - 新增“继续加载”原生 button（加载中 `aria-busy`/`aria-disabled`、文本“正在加载更多…”，保持同一 DOM 节点与焦点）；列表原子追加下一页并去重；追加前捕获 `window.scrollX/Y`，`useLayoutEffect` 绘制前恢复，焦点留在触发按钮。
   - 隐藏/未授权变化：后台 SSE `changed` 重新取第一页；若授权 `version` 未变则完全忽略（不清已加载页/continuation/焦点/滚动）。可见变化（新 version）时丢弃旧 continuation，重置为新基线第一页。
   - `cursor-invalid`（过期/TTL、可见内容或基线变化、旧代授权、篡改等）：立即清空全部旧页、continuation、展开依据，显示“续页已失效，请重新读取”和说明；表单仍可重新读取新链。`unavailable`：清空并显示需求不可用；`revoked/closed`：立即清空全部页/继续加载按钮/展开依据并禁用表单（旧 alert 语义保持）。
   - 切换主体/active↔completed/重新读取：立即清空旧页与旧 continuation，loading 即旧列表为空；旧 continuation 请求被 abort 且 token/epoch/seq 检查丢弃；即使迟到响应到达也不会追加或覆盖当前范围。
   - 分页状态行（`.paging-status`，`aria-live=polite`，非 `role=status` 以避免与既有查询状态冲突）显示已显示条数、剩余预算、是否仍有更多/已到可见末尾；`budget-exhausted` 且无 continuation 时展示上限说明，不宣称全部。

## 有界本地限制常量（内部安全界，非 P2/产品 SLA）

`TIMELINE_CONTINUATION_LIMITS`（`timeline-paging.ts`）：

| 常量 | 值 | 说明 |
| --- | --- | --- |
| `defaultPageSize` | 50 | 未指定 `pageSize` 的续页请求默认页大小 |
| `maxPageSize` | 100 | 单页最大；`0/负数/小数/字符串/超过 100` → `invalid-request` |
| `defaultMaxItems` | 500 | 未指定 `maxItems` 的单链默认总预算；默认即可覆盖 498 active 或 500 completed 全量 |
| `maxTotalItems` | 1000 | 单链总预算硬上限；`0/超过 1000/非整数` → `invalid-request` |
| `ttlMs` | 60,000 | 每个后继 token 自签发起 60s；过期/时钟回退 → `cursor-invalid` |
| `maxTokens` | 64 | 每 view handle registry 上限；FIFO 驱逐最旧（保护当前后继），被驱逐 token → `cursor-invalid` |

覆盖性：冻结大世界 498 active / 500 completed 均用默认预算 500 可达（active 10 页×50 最后 48；completed 5 页×100 最后预算 0、无假 `hasMore`）；`maxItems` 可调至 1000。若未来单 lifecycle 超过 1000 条可见需求，单链受 `maxTotalItems=1000` 约束并在预算耗尽时返回 `limitations:['budget-exhausted']`、无 continuation（不能一次读全，需重新读取/分段视图）；当前 500/498 触发条件已覆盖。该上限不冒充 P2/生产 SLA；#62 `requirements.read` 的 50 条总预算与 `rq1.` token 保持零改动。

## 续页契约、状态机与错误语义

请求（paged 模式：`lifecycle` 列表且至少携带 `pageSize`/`maxItems`/`continuation` 之一；`filter/sort` 永不支持）：

```text
{ capability:'workbench.timeline.read',
  lifecycle?: 'active' | 'completed',       // 缺省归一化为 active
  pageSize?: 1..100 (默认 50),
  maxItems?: 1..1000 (默认 500, 整条链总预算),
  continuation?: 1..128 字符串来自上一页响应 }
```

成功页（additive，`page` 仅 paged 模式出现）：

```text
{ status:'ok', scope:'active'|'completed',
  businessTimeZone:'Asia/Singapore',
  items:[...本页授权 TimelineRequirementView...],
  coverage, limitations,                          // 完整授权基线的聚合质量
  version:'tl1:...',                              // 完整授权基线的版本，跨页稳定
  page:{ hasMore, remainingBudget,
         continuation?, limitations:[]|['budget-exhausted'] } }
```

- **归一化与指纹**：`fingerprint = JSON.stringify(['workbench.timeline.read','timeline-paging/v1', lifecycle, pageSize, maxItems])`。缺省 `lifecycle` 与显式 `active` 归一化等价；其他字段任何变化（lifecycle/pageSize/maxItems）不匹配 → `cursor-invalid`。**指纹不符仅拒绝本次请求，不消耗、不撤销原合法 token/chain；原 token 仍可继续使用（#104 F4 文档与断言一致）。** `continuation` 不在首链指纹中，但每次后继由同一链 mint。
- **绑定**：token 存于当前 handle pager registry；`TimelinePagingBinding{subject, scope, destination, purpose:'workbench.timeline.read'}`（`scope/destination` 来自受信 ReadContext，无则 null）随 chain 固化；`sameBinding` 复核。`ViewClient` 每 handle 独立 pager；跨 handle/跨 subject token 不在 registry → `cursor-invalid`；`rq1.` 与 `tlp1.` 互不解释 → `cursor-invalid`；任意篡改/未知 → `cursor-invalid`。
- **完整授权基线**：首链 `readAuthorizedBaseline(lifecycle)` 执行当前授权裁剪→投影，保存深冻结的完整有序 `items`（全部，不限本页）、`version`、`coverage`、`limitations`、`businessTimeZone`、`scope` 与 `authRevision`；chain 仅接受严格按 id 升序的规范基线。每页（包括 replay）重新执行 provider 当前完整授权投影，并通过 `stableText` 对**全部 item**逐项比对 + version/quality/coverage/limitations/scope/timeZone 比对；不只比较当前页或已交付前缀。因此：隐藏/未授权记录（对 A 的 `LH-*`）与另一 lifecycle 范围（active 链看 completed `LC-*`）变化不改变 A 的可见基线、版本、hasMore、预算与 continuation；任一可见字段变化（即使在尚未加载的后续页，如 `LA-0300`）使旧 token `cursor-invalid` 并清除该 chain 的所有 token。
- **授权代际与撤权**：每页进入前后读取受信 `revision()`；缺失/非法/抛错 → `unavailable` 并清空 token（首链 fail closed，不读源；paged 路径观察到该失败会 latch 整个 handle）。`revision` 变化但已交付仍可读（例如无关主体撤权）→ 旧代 token `cursor-invalid`、旧代 token 清除；新首链按新代建立可继续。`policy.authorize()` 或任一已交付 id `mayRead` 失败/观察到撤权 → `latch()` 永久 fenced、清空全部 token、调用 `onFence` 置位 whole-handle `timelineFenced`、关闭 pager、返回 `unavailable`；**无论撤权由 paged 还是 legacy list/detail 路径观察到，同旧 handle 的 legacy list/detail/paged 后续全部永久 unavailable；重授权后旧 handle 不复活，新 handle 才能读新基线**（受管 store 为权威 grant；注入源残余 (d) 见下）。终尾 fence 在每次分页与 replay 前后再次复核 authorize/已交付 id/本页 id/revision/live/cancelled。
- **TTL/时钟**：每 token 记录 `issuedAt`/`expiresAt=now+60_000`；每次访问先 prune：`now<issuedAt` 或 `now>=expiresAt` 删除该 token → `cursor-invalid`；时钟非有限/抛错 → 清空 token、`unavailable`；回退（`now<issuedAt`）→ `cursor-invalid`。
- **预算与 hasMore**：首链 `take=min(pageSize,maxItems,baseline.length)`，`remaining=maxItems-take`，`hasMore=baseline.length>take`；后继 `take=min(pageSize,entry.remainingBudget,baseline.length-startIndex)`，`newRemaining=remaining-take`，`hasMore=baseline.length>deliveredAfter`。`hasMore`/`remainingBudget` 均基于授权裁剪后基线计算，隐藏项不进入数量/预算。`hasMore && remaining>0` 时签发唯一后继（`remainingBudget=newRemaining`、`startIndex=deliveredAfter`）；`hasMore && remaining===0` 时 `limitations:['budget-exhausted']` 且无 continuation；`hasMore=false` 时无 continuation、limitations 为空。`continuation` 不透明随机 `tlp1.<uuid>`（`crypto.randomUUID`），不接受客户端自报位置/预算/afterKey/offset（`invalid-request`）。
- **幂等 replay 与并发**：首链提交后继；后继首次提交时同步标记 `consumed=true`、冻结 `outcome.result`、更新 `chain.deliveredCount`、至多登记一个后继。此后任意重复/并发呈现同一 token（含并发 `Promise.all`）返回**同一冻结页与同一后继 token**，不再扣预算/不生成分叉后继；TTL 过期后的 replay 仍按过期处理（prune → cursor-invalid）。预算耗尽终页 replay 仍返回同一终页，无新 token。
- **错误矩阵**：

| 情形 | 结果 |
| --- | --- |
| `requirementId` + 任意分页字段、`filter`、`sort`、未知字段/非法 pageSize/maxItems/continuation 形状、非法 lifecycle、禁用的位置/预算自报字段（offset/remainingBudget 等） | `invalid-request`（pager 归一化或 capability 路由；不读源；不消耗 token） |
| 未知/随机/篡改 token、跨用途 `rq1.`、跨 handle、跨 subject、跨 lifecycle、pageSize/maxItems 指纹不符、过期、时钟回退、无关授权代际变化、完整授权基线任何可见变化 | `cursor-invalid`（不交付任何页数据；指纹不符仅拒绝本次请求、不消耗/不撤销原合法 token；过期/旧代/基线变化/无关代际变化清除相关旧 chain token） |
| 观察到的授权丢失/撤权/粗粒度 `authorize` false/已交付 id 不再可读/受管 store grant 消失、缺失或非法可信 revision、非法时钟、源不可用/取消 | `unavailable`（latch 时永久 fenced 并清空 token、回写 whole-handle fence；legacy list/detail/paged 全部拒绝；不读源/不泄漏） |
| 调用方 `AbortSignal` 取消（同步检查点） | `cancelled`（不提交 token/预算） |
| legacy 无分页字段 timeline list/detail | 原成功形状、无 `page`、全量授权投影；行为兼容 |

## 实际验证命令与结果（最终恢复并重建后实跑）

环境：Windows 11 专业版 10.0.26300 x64；Node `v26.15.0`；Chrome `158.0.8127.109`（Playwright channel `chrome`，headless）；`@playwright/test 1.65.2`；Vite `8.2.4`；浏览器视口 `360×760`。

| 命令 | 结果 |
| --- | --- |
| `node ./node_modules/typescript-native/bin/tsc -p tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | PASS，exit 0，4 项目（contracts/presentation/core/dsh-plugin） |
| `node --test tests/integration/timeline.test.mjs tests/integration/timeline-paging.test.mjs` | PASS，**25/25**（旧 timeline 12 + paging 首版 10 + 整改新增 3：F1 注入/受管 + F3 后端），exit 0 |
| `node --test tests/integration/*.test.mjs` | PASS，**425/425**（原 412 + paging 13），exit 0，27.6s（整改后最终重跑） |
| `node scripts/check-architecture.mjs` | PASS，exit 0；Source graph **44 modules / 112 declared edges**；contracts 6 + presentation 1 + core 1 + dsh-plugin backend/client 2 共 10 bundle 边界通过 |
| `node --test tests/architecture/*.test.mjs` | PASS，36/36，exit 0 |
| `node_modules/.bin/vitest.cmd run tests/foundation` | PASS，2 文件 / 18 例，exit 0 |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | PASS，8/8，exit 0 |
| `node --test scripts/tests/*.test.mjs` | PASS，49/49，exit 0 |
| `node tests/harness/main.mjs` | PASS，exit 0；旧 A/B 展示保持 `A: R-101 Release preparation · 2026-12-18` / `B: R-102 Intake review · 2026-12-21` |
| `node node_modules/@playwright/test/cli.js test --config tests/browser/playwright.config.ts` | PASS，**20/20**（foundation 1 + seen 4 + timeline 5 + timeline-paging 10：首版 6 + F2/F3 新增 4），exit 0，24.2s（整改后最终重跑，真实 Chrome 158.0.8127.109） |
| `git diff --check` / `git status` | PASS / clean（最终报告提交前仅报告/README 待提交；最终提交后 clean） |

未使用 `pnpm` 包装脚本（本机 pnpm shim 输出为空，沿用直接入口；CI 由 lead/整合入口读回）。未将测试数当作验收。

## 独立预期与关键反例（新增后端 10 例 + 浏览器 6 例）

后端 `tests/integration/timeline-paging.test.mjs`（真实 `createBackendRuntime` 注入 fixture + 真实 `createManagedBackendRuntime({r101DatabasePath})` 临时 SQLite）：

1. **legacy 兼容 + additive page**：无分页字段 list/detail 无 `page`、原 items/version 保持；paged active `{pageSize:2,maxItems:5}` 返回 R-101/R-103、`hasMore:true, remainingBudget:3`、`tlp1.` token；三页拼接 = 同基线 unpaged 前 5 项；`version/coverage/limitations` 跨页等于基线；结果深冻结；隐藏 R-102/R-105/R-106 不出现。
2. **replay/并发/单后继**：t1 首次返回第二页+后继 t2 预算 1；重放 t1 与 t2 相同；4 并发重放 t1 全部同一冻结页且同一后继 t2；3 并发首次呈现 t2 全部同一终页 `{hasMore:true, remainingBudget:0, limitations:['budget-exhausted']}` 无 continuation；之后 replay t2 仍同终页，不重复扣预算/不分叉。
3. **token 绑定/隔离**：`rq1.` 与 `tlp1.` 互换均 `cursor-invalid`；`requirements.read` 仍 `maxItems 51`/`pageSize 11` 为 `invalid-request`；篡改/随机 token、同 subject 新 handle、跨 lifecycle completed、改 pageSize/maxItems 均 `cursor-invalid`；省略 lifecycle 与显式 active 归一化等价；`requirementId`+pageSize/maxItems/continuation 均 `invalid-request`。
4. **边界与非法选择器**：22 组非法 pageSize/maxItems/continuation/filter/sort/lifecycle/自报位置字段/未知字段 → `invalid-request`；legacy list 带 filter/sort 也拒；`requirementId` 隐藏目标带 pageSize 为 `invalid-request`（不泄漏目标）；默认 pageSize 50/maxItems 500；仅 maxItems=3 → 3 条、remaining0、hasMore true、budget-exhausted 无 token；请求 >可见行 → hasMore false、remaining 反映未用预算、无 token；A 7 active vs B 1 active，隐藏不进入 hasMore/预算。
5. **大世界 498/500**：A active unpaged 498 条 `LA-0001..LA-0498`、coverage partial/source-partial、首条 nextNode 显式无歧义、LA-0100 改期 occurredAt、LA-0498 零节点；默认 `{pageSize:50}` 10 页长度 `50×9+48`，逐页 version/coverage/limitations/scope/timeZone 等于基线，拼接逐项等于 unpaged；末页 `{hasMore:false, remainingBudget:2, limitations:[]}`。completed 500 条 `LC-0001..LC-0500`，`{pageSize:100}` 5 页各 100，拼接逐项等于 unpaged，末页 `{hasMore:false, remainingBudget:0}` 且无预算耗尽（没有假 hasMore）。`{pageSize:100,maxItems:250}` 三页 100/100/50 remaining150/50/0，末页 `hasMore:true, limitations:['budget-exhausted']` 无 continuation，拼接等于 unpaged 前 250。B 仅见 3 条 `LH-*`；B token 在 A handle 上 `cursor-invalid`，B 自己可继续到 `LH-002`。
6. **隐藏 vs 可见基线**：大世界 A 首链 50 条 token t1；更新未授权 `LH-001` 标题、active 链外的已授权 completed `LC-0001` 标题后，t1 继续第二页（LA-0051..LA-0100）成功，version/coverage/limitations 不变，remaining400，hasMore true 有新 token；新首链 version/hasMore/预算一致。随后更新 `LA-0300`（在第 1 页已交付 50 条之外、也在第 2 页之外，但属于完整 active 基线），旧 t2 返回 `cursor-invalid`；新建首链 version 变化、可继续第二页；旧 t2 仍 `cursor-invalid`。
7. **TTL/时钟/授权代际/撤权/缺失 revision**：now=1,000,000 首链 t1；+59,999 继续成功得 t2；now=1,060,000（t1 恰到期）t1 `cursor-invalid`，t2 仍有效继续得 R-108；时钟回拨到早于签发时新 token `cursor-invalid`；无关主体 B 撤权使 A 交付仍可读但旧代 token `cursor-invalid`，新首链 version 相同；撤权 A 后旧 handle token/新查询 `unavailable`，新 handle `unavailable`；grant A 后旧 handle 仍 `unavailable`，新 handle 首链 ok，旧 token 在新 handle `cursor-invalid`；非法时钟 NaN → `unavailable` 且清 token，恢复后旧 token `cursor-invalid`；注入源无 `contextRevision` 时 paged 请求在读取源前 `unavailable`（fixture.stats.reads=0），legacy unpaged 仍 ok。
8. **partial/unknown/未知日期/歧义保持**：小世界 active 4 页逐项等于 unpaged；R-103 partial 零节点/quality partial/source-partial；R-104 nextNode 有名称无 plannedDate；R-107 nextNode null；每页 aggregate partial/source-partial；completed 小世界 R-105 一页终止 remaining499；coverage partial/unknown 时 completed 空集仍 ok、items[]、coverage partial/unknown、对应 limitations，page `{hasMore:false,remainingBudget:5,limitations:[]}`。
9. **容量 64**：同 handle 连续 65 条首链各得不同 token；最旧 token[0] 被驱逐 `cursor-invalid`，最新 token[64] 可继续得 R-103；被驱逐不毒化 handle，新链仍 ok。
10. **真实受管默认 R-101 store**：同一 handle 无 ports；paged active `{pageSize:1,maxItems:500}` 等于 unpaged active（R-101 唯一、version/coverage/limitations/quality 相同），page `{hasMore:false,remainingBudget:499,limitations:[]}` 无 continuation；重复查询 ok；paged completed 等于 unpaged completed（items[]、complete、page remaining500 无 continuation）；detail 不带 page 且拒绝 pageSize；B/Mallory 的 paged active/completed 均 `unavailable`；真实 `applyReschedule` 后同 handle 下次 paged active 看到新 version、原计划12-18/当前12-20、quality complete 无限制，page remaining499；completed 仍 ok 空；真 `revoke('A')` 后旧 handle active/completed 与全新 handle active/completed 全部 `unavailable`。

浏览器 `tests/browser/timeline-paging.spec.ts`（真实 Chrome，合成 bridge 持久 handle；原 10 例全部保持通过）：

1. **大量行全部加载**：大世界 active 首屏 50 条；连续点击“继续加载”9 次逐页 100…498 条，每次断言唯一无重复（id 集合大小=行数）；首 LA-0001、末 LA-0498，无 LC-*/LH-*；分页状态“已显示 498 条获准需求 · 本次剩余预算 2 · 已到可见末尾”，继续按钮消失，无横向溢出。切 completed 读取：旧列表清除，50 条全 LC-*（首 LC-0001），无 LA-0001，预算 450；再继续得 100 条（第 100 条 LC-0100）、预算 400。
2. **追加原子/焦点/滚动**：大世界首屏 50 条，滚到底部记录 `scrollY>200`；聚焦 `.load-more` 按 Enter；等待 100 条，前 50 条 id 与追加前完全一致，后 50 条为 LA-0051..LA-0100，唯一 100；`window.scrollY` 与追加前完全相等，`.load-more` 仍为 `document.activeElement`，`aria-busy=false`，分页状态“已显示 100 条…剩余400…仍有更多”；再按 Enter 得 150 条，前 100 保持不变，第 150 为 LA-0150，焦点仍在按钮，无横向溢出。
3. **隐藏/可见变化**：加载 2 页 100 条后，后台更新隐藏 LH-001（SSE changed），等待后仍 100 条、状态预算400；继续加载成功追加至150（LA-0150），说明旧 continuation 仍有效。`silent:true` 更新第 300 条 LA-0300 后直接点继续：旧 continuation 被服务端拒绝，UI 状态“续页已失效，请重新读取”、行数0、无继续按钮、显示令牌失效说明；重新读取恢复新首链 50 条。再加载至100 条后，后台可见更新 LA-0001 标题（SSE changed，新 version）：新标题出现且列表重置为新基线第一页 50 条（预算450），不混入旧页。
4. **TTL 过期**：大世界首屏 50 条；`advanceClock 60001ms`（超过 60s TTL）后点继续 → 状态“续页已失效，请重新读取”、行数0、无继续按钮、note 含“续页令牌已失效（过期、内容或授权基线变化）”；表单仍可用，重新读取首链 50 条并可继续至100条。
5. **迟到旧页/切范围/切主体**：加载100条后安装 `page.route('**/fixture/query?subject=A&continuation=*')` 挂起来自 active 的继续请求（断言 URL 含 `continuation=tlp1.`）；切 completed 并读取，旧列表在 loading 即清空，完成后 50 条 LC-*（首 LC-0001）；放行迟到 active 响应再等300ms，仍只有50条 LC-*，无 LA-0051/LA-0001，预算450；completed 继续加载仍正常工作到100条 LC-0100。切主体 B 读取：仅3条 LH-001..003，无 LA/LC，无继续按钮。
6. **加载多页后撤权/重授权**：大世界加载2页100条，展开 LA-0001 改期依据看到 `Synthetic large-world checkpoint`；`control revoke A` 后立即状态“需求不可用”、alert“访问已撤销，已立即清除受限内容”、行数0、无继续按钮、展开证据不在 DOM、读取按钮禁用。grant A 后通过切换主体 B→A 重挂载全新 UI handle，读取得到全新基线第一页50条 LA-0001…，继续按钮可见。

## 变异验证（临时修改生产/UI 源码→重建/运行→恢复，最终已恢复并重建，工作区 clean）

| 变异 | 目标缺陷 | 实跑结果 |
| --- | --- | --- |
| M1 `composition.ts` 注入分支跳过 `mayRead` 裁剪（隐藏记录进入基线/hasMore/预算） | 授权先于投影/分页计数 | FAIL exit1；`timeline-paging.test.mjs` 多例失败（legacy/大世界/隐藏/预算/partial 等） |
| M2 `timeline-paging.ts` `sameBaseline` 只比较已交付前缀、忽略 version/quality/后续页 | 基线只比当前页 | FAIL exit1；仅 `hidden/unauthorized changes... visible changes beyond current page` 失败（9 pass / 1 fail） |
| M3 禁用 `entry.consumed` 分支（重放重新计算/分叉后继） | 重放扣预算/多后继 | FAIL exit1；仅 `same token replay and concurrent...` 失败（9/1） |
| M4 `safeAuthorize`/`readable` 恒 true（跳过粗粒度授权与已交付 id 复验） | 撤权不清 token/fence | FAIL exit1；仅 `TTL expiry... revocation...` 失败（9/1） |
| M5 禁用 TTL prune 与到期边界检查 | token 过期未拒绝 | FAIL exit1；仅 `TTL expiry...` 失败（9/1） |
| M6（观察）仅移除 UI 迟到 token/epoch 守卫 | 单层迟到防护 | 仍 PASS：AbortController 层单独拦截；说明双层防护；随后 M7 同时移除取消层后捕获 |
| M7 UI `read()` 不再取消/递增旧续页，同时移除迟到 token/epoch/abort 守卫 | 旧页迟到覆盖/混入 | FAIL exit1；`late old continuation response...` 失败（预期50实际0，旧响应污染当前范围） |
| M8 UI 追加时重复 `appended` | 继续加载重复追加 | FAIL exit1；`continue loading appends atomically...` 失败（预期100实际150） |

首版变异 M1–M8 均在 `finally` 中 `git checkout -- <file>` 恢复；生产变异每次经 Nx 重建；首版恢复重建后 22 个 timeline 测试 22/22、浏览器全量 16/16、完整集成 422/422 通过（历史记录）。

### 第一轮整改（#104）新增变异验证（均以原文件内容恢复或 git 恢复并重建；最终 clean）

| 变异 | 目标缺陷 | 实跑结果 |
| --- | --- | --- |
| M9 `composition.ts` 将 `onFence` 改为空函数（paged latch 不回写 whole-handle fence） | F1 句柄栅栏分裂 | FAIL exit1；`timeline-paging.test.mjs` 3 例失败（F1 注入、F1 受管真实 SQLite/WAL、TTL/撤权 token 用例） |
| M10 `app.tsx` 在 `loadMoreInFlightRef` 时直接返回（丢弃在途 SSE） | F2 可见 SSE 被丢 | FAIL exit1；真实 Chrome `F2 visible SSE arriving while a continuation is in flight...` 失败（旧标题保留、未重置到新基线） |
| M11 `app.tsx` 后台探测重新携带 `pageSize/maxItems`（后台刷新铸造 paged token） | F3 隐藏风暴驱逐用户 token | FAIL exit1；真实 Chrome `F3 64 hidden-only background updates...` 失败（点击继续后行数预期100实际0） |
| M12 `timeline-paging.ts` 指纹不符时 `invalidateChain(chain)`（错误撤销原合法 chain） | F4 与文档不符/误杀合法 token | FAIL exit1；`token binding...` F4 用例失败（12 pass / 1 fail）；恢复后 13/13 |

整改后最终恢复并重建实跑：timeline 25/25、完整集成 425/425、浏览器全量 20/20、架构检查 44 modules/112 edges + 架构测试 36/36、foundation 18/18、handover 8/8、governance 49/49、harness PASS、root/browser tsc exit0、Nx 无缓存 build 4 项目 PASS。首版 M1–M8 记录保留为历史。

## 受影响/残余与未测项

- **#62 `requirements.read` 零改动**：未修改 `packages/worknerve/src/domains/context/continuation.ts`、`REQUIREMENT_CONTINUATION_LIMITS`、`rq1.` registry 或 requirements 分页测试断言；新 pager 独立文件/独立前缀/独立 registry/purpose。跨用途 token 互换均拒绝。
- **旧 timeline 断言变更（诚实记录）**：旧 `tests/integration/timeline.test.mjs` 的 `purpose isolation` 曾断言 timeline 携带 `pageSize:2` 与 `continuation:'opaque'` 均 `invalid-request`；按本轮授权，lifecycle 列表的 `pageSize`/`continuation` 变为合法 paged 协议（`continuation:'opaque'` 现为 `cursor-invalid`），该一例断言按新契约更新；其余 11 个 timeline 集成用例与旧 5 个 timeline 浏览器用例断言未放宽、全部保持通过。`requirements.read` 分页仍按 #62 拒绝 `pageSize/maxItems` 越界及未支持选择器。
- **仍未接 #64 `observe()` / #65 `observeDelta()`**：时间轴续页是 query 语义；未宣称真实宿主 push/Delta 连续性。**真实 Chrome 20 例均运行于合成 fixture bridge（注入 `ports.timeline`、合成 SSE/控制端点），不是真实受管 R-101 宿主 E2E**；真实受管路径证据来自临时 SQLite/WAL 集成测试（F1 混合 fence 与两次 #49 改期 paged）。后台版本探测使用 legacy unpaged 完整授权读（不铸造/驱逐用户 continuation token）；真实受管 R-101 的失效驱动仍未接线，留待 (a) 安排。
- **(d) 注入源 revision 历史残余未变**：受管 R-101 以 store 权威 grant/context revision 为准；注入 `ports.timeline` 若从未观察旧句柄即重授权，仍依赖端口残余（本轮未混入 (d)）；新 pager 在受管与注入两分支均补了每页完整基线/revision/撤权复验，但不声称修复 (d) 的“从未观察即重授权”历史证明问题。
- **大世界合成边界**：仅公开合成 998 条（498 active + 500 completed + 3 hidden）与现有小世界；不是 500 行真实产品 SLA/性能验收；`maxTotalItems=1000` 为本地安全界，单 lifecycle 超过 1000 条时需重新规划/分段；分页仅支持 lifecycle 列表，不支持 `filter/sort`，单目标详情保持不分页。
- **浏览器 harness 边界**：Vite fixtureBridge 的持久 per-subject handle 是为合成浏览器会话的运输适配（每 HTTP 请求复用同 ViewClient handle 以保留 pager registry；reset/world/revoke/grant/close 退役旧 handle）；真实 DSH 宿主会话/多标签/重连/取消/重授权 handle 生命周期仍需独立宿主验证。未测试真实 Windows 触控板/物理滚轮、断网恢复、长时间重复加载内存/计时器、主题/动效/完整 Atlas 引擎/完整 P2/FR13；未接真实企业/凭据/外网/发布部署。未改权威设计/冻结 Atlas/根配置/锁文件/CI/依赖。
- **#68 / 阶段状态**：本轮只交付 (b) 工程候选；#68 其余后置与独立复核仍在；本报告不签 PASS，不宣称完整 #68、P2、FR13 或阶段/产品验收。

## 结束时实际时间与可得用量

- 首版候选交付约 2026-12-16 09:46 SGT；第一轮独立复核整改于 2026-12-16 09:57–10:20 SGT 前后在每日 02:00–20:00 窗口内完成（早于 10:20 目标；最终时间以回执 `Get-Date` 换算为准；20:00 硬停止未触及）。
- 可得用量：本会话/任务 token 数、费用与宿主并发额度计数 **Unknown**（宿主未向本实施会话暴露用量计量）；未新增外部请求、模型调用或依赖；整改后本地验证耗时：完整集成约 27.6s、架构测试约 30.0s、浏览器 20 例约 24.2s；变异 M1–M12 各一次重建/目标测试已在上述记录。
