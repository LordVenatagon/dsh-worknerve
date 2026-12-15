# WorkNerve #68 · M3 需求时间轴：下一节点、改期与依据 · 实施与验证报告

## 任务、授权、基准与候选状态

- 任务：`WN-M3-ATLAS-TIMELINE` / [#68](https://github.com/LordVenatagon/dsh-worknerve/issues/68)，父目标 [#2 需求工作台](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。Intake：[issue #68 comment 7728334648](https://github.com/LordVenatagon/dsh-worknerve/issues/68#issuecomment-7728334648)。
- 授权：[常设阶段接续 WN-STAGE-CONTINUE-20261215-r1](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7719924098) 与连续交付规则 PR #87；`#49`、`#61`（PR #86）、`#62`（PR #88）、`#64`、`#65`、`#66`（PR #92）、`#67`（PR #93）已合入基准。仅公开合成数据、真实本地 runtime/module 与合成浏览器 harness；未接真实企业平台/凭据、真实 DSH 宿主外发、发布部署、#10 封存域或冻结 Atlas 原件。
- 执行身份：协调者 `lead` 委派的单一实施写入会话 `atlas-timeline-implementer`；attempt `m3-atlas-timeline-01`；分支 `codex/m3-atlas-timeline`；隔离 worktree `D:\itemPerson\dsh-worknerve-wt\m3-atlas-timeline`。未创建子 Agent，未调用 GitHub 写接口。
- 起始基准：`main` = `20424af5a8b64cf6041f4df049e5bd18d1484d44`（工作区 clean）。
- 提交记录（分步提交）：
  - `feat(m3): add authorized workbench timeline projection and R-101 occurrence instants (#68)`：公共契约、DD06 纯投影、R-101 发生时刻加法、composition/capability 授权接线、presentation 业务时区格式化与客户端导出。
  - `test(m3): cover timeline browser replay, authorization, unknown dates and viewport stability (#68)`：合成 fixture、10 个集成用例、5 个新增浏览器用例、浏览器 harness 时间轴 UI/样式/合成桥。
  - `docs(m3): report timeline projection and browser verification (#68)`：本报告。
  - 最终候选 head = 包含本报告的 `codex/m3-atlas-timeline` 提交；精确 SHA 以交付回执和 `git rev-parse HEAD` 为准（未合入 main）。
- 状态：**review-ready / 候选可审**（仅实施方自测与证据交付；**独立复核待未参与实施的新上下文执行；本报告不签发 PASS、M3 阶段验收或产品验收**）。

## 原目标与本次交付

现有客户端只展示 `requirements.read` 的最小字段（id/title/plannedDate），没有生命周期节点、下一节点、改期历史或依据。本次沿真实 `ViewClient`/受管 runtime 入口补齐一条**授权、只读、可组合的 Workbench 时间轴投影**并在合成浏览器 harness 中交付可用界面：

1. **公共契约**（`packages/contracts/src/view.ts`）：新增 `workbench.timeline.read` 的返回类型 `WorkbenchTimelineResult`、`TimelineRequirementView`、`TimelineNodeView`、`TimelineEvidenceView`、`TimelineRescheduleView`、`TimelineNextNodeView`、`TimelineLifecycle`；`ViewRequest` 增加可选 `lifecycle: 'active' | 'completed'`（仅时间轴用途；旧能力行为不变）。
2. **DD06 纯投影**（新增 `packages/worknerve/src/domains/perception/timeline.ts`）：`projectRequirementTimeline(input, request)` 消费已提交、已授权的 Context 阶段/里程碑/证据与需求排期，输出规范排序、深冻结的时间轴视图与内容版本 `tl1:<16hex>`。不读存储、不读墙钟、不调用模型；不从标题/日期/数组顺序推断。
3. **R-101 真实 store 与 #49 改期组合**（`packages/worknerve/src/infrastructure/r101-store.ts`）：`R101RescheduleCommand` 增加可选 `occurredAt`（带显式 `Z`/`±HH:MM` offset 的合法 instant）；同事务在新增加法表 `reschedule_time(seq, occurred_at)` 记录发生时刻；新增只读、需当前 grant 的 `readTimelineSchedule`。既有 `read()` 返回形状、事件、收据、读单元、Delta、#61 上下文表与 M2 行为不变；无 `occurredAt` 的改期仍被接受，但时间保持未知。
4. **受信装配与授权**（`packages/worknerve/src/capabilities/index.ts`、`composition/index.ts`）：
   - 受管 `r101DatabasePath` 运行时由 R-101 store 的已提交 Context 投影 + `readTimelineSchedule` 生成 `R-101` 时间轴；阶段/边/证据与下一节点来自真实 #61 Context seed（`R-101-P3 Verification` 由显式 `state:'next'` 得出），证据保留 `observedAt`，改期发生时刻来自 #49 真实提交。
   - 注入 `RuntimePorts.timeline` 的合成世界（浏览器 harness）由受信 composition 先按当前 `RequirementAccess.mayRead` 粗粒度授权裁剪、再按范围过滤/投影，交付前再次复验每项许可；隐藏记录不进入结果、计数、质量或版本。每个 view 句柄在已交付范围失去许可/观察到撤权后永久 fenced，重授权后旧句柄不复活，仅新句柄读新基线。
   - 新能力拒绝分页/续页字段（`invalid-request`）与非法 `lifecycle`，保持 `requirements.read` 分页令牌与 `requirements.context.read` 目的隔离；无 resolver 时 `unavailable`；未知 capability 仍 `unsupported`。
5. **业务时区格式化**（`packages/presentation/src/index.ts`，`packages/dsh-plugin/src/client/index.ts` 导出）：`formatBusinessZonedTime(instant, timeZone)` 将权威 instant 在已确认业务时区（合成场景 `Asia/Singapore`）格式化；**date-only 计划日期不经过该函数**，原样展示，不做宿主/浏览器时区换算。
6. **浏览器 UI**（`tests/harness/browser/app.tsx`、`style.css`、`vite.config.mts`）：在现有 Vite + React + Playwright 合成 harness 中扩展为时间轴；合成桥经真实 `createManagedBackendRuntime({ ports: fixture.ports }).openView(subject).query({capability:'workbench.timeline.read', ...})` 读取，不绕过运行时授权。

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

实际结果：**6 passed（5.3s）**——原 `foundation.spec.ts` 1 例保持通过，新增 `timeline.spec.ts` 5 例全部通过。新增用例即独立可回放的浏览器操作脚本与断言（每例先 `POST /fixture/control reset`，仅合成控制端点可 `reset/update/coverage/revoke/grant`，同源校验）；完整步骤在 [tests/browser/timeline.spec.ts](../../tests/browser/timeline.spec.ts)，fixture 在 [tests/fixtures/timeline.mjs](../../tests/fixtures/timeline.mjs)。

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

生产源码与构建（最终候选，报告提交只改文档；最后的小幅补丁仅改浏览器 harness/test）：

| 命令 | 结果 |
| --- | --- |
| `node ./node_modules/typescript-native/bin/tsc -p tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | PASS，exit 0，4 项目（contracts/presentation/core/dsh-plugin） |
| `node --test tests/integration/timeline.test.mjs` | PASS，10/10，exit 0（在最终测试补丁后重跑） |
| `node --test tests/integration/*.test.mjs` | PASS，381/381，exit 0（含新增 10 例；原 #49/#60/#61/#62/#64/#65/#66/#67 与 delta/R101 全量保持；在最终 app 补丁前同一生产源实跑；随后仅重跑 timeline 10/10） |
| `node --test tests/integration/view-snapshot.test.mjs tests/integration/view-delta.test.mjs tests/integration/context-graph.test.mjs tests/integration/context-page.test.mjs tests/integration/r101-context.test.mjs` | PASS，224/224，exit 0 |
| `node scripts/check-architecture.mjs` | PASS，exit 0；Source graph 42 modules / 105 declared edges；10 个 bundle（contracts 6 + presentation 1 + core 1 + dsh-plugin backend/client 2）边界/输入全部通过 |
| `node --test tests/architecture/*.test.mjs` | PASS，36/36，exit 0 |
| `node_modules/.bin/vitest.cmd run tests/foundation` | PASS，2 文件 / 18 例，exit 0 |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | PASS，8/8，exit 0（M1 历史状态未改） |
| `node --test scripts/tests/*.test.mjs` | PASS，49/49，exit 0 |
| `node tests/harness/main.mjs` | PASS，exit 0；`A: R-101 Release preparation · 2026-12-18`，`B: R-102 Intake review · 2026-12-21`（旧展示回归） |
| `node node_modules/@playwright/test/cli.js test --config tests/browser/playwright.config.ts` | PASS，6/6（foundation 1 + timeline 5），exit 0，5.3s；Chrome 158.0.8127.109 / Node 26.15.0 |
| `git diff --check` | PASS，exit 0 |

未将报告/测试数量当作验收；未执行 `pnpm` 包装脚本（本机 pnpm shim 输出为空，沿用既有直接入口；CI 由 lead/整合入口读回）。

## 新增/修改文件清单

生产源/契约：

- `packages/contracts/src/view.ts`：新增时间轴结果/节点/证据/改期/下一节点类型、`WorkbenchTimelineResult`、`ViewRequest.lifecycle` 与 `ViewQueryResult` 加法联合。
- `packages/worknerve/src/domains/perception/timeline.ts`（新增）：DD06 纯投影 `projectRequirementTimeline`、zoned instant/date 校验、`RequirementTimelineSource` 端口类型。
- `packages/worknerve/src/infrastructure/r101-store.ts`：`occurredAt` 校验/可选写入、`reschedule_time` 加法表、`readTimelineSchedule` 授权读；旧 API/表/形状保持。
- `packages/worknerve/src/capabilities/index.ts`：`ViewClientOptions.timeline` 与 `workbench.timeline.read` 路由、参数/目的校验。
- `packages/worknerve/src/composition/index.ts`：`RuntimePorts.timeline`/`businessTimeZone`；受管 R-101 时间轴与注入源授权裁剪/最终复验/句柄 fence；注入 `createViewClient`。
- `packages/worknerve/src/domains/context/snapshot.ts`：仅让共享 `describeViewSnapshotData` 对时间轴联合保持 total/保守（时间轴不声明 #64 push 生命周期）。
- `packages/presentation/src/index.ts`：`formatBusinessZonedTime`（业务时区 instant 格式化，date-only 不经过）。
- `packages/dsh-plugin/src/client/index.ts`：重导出 `formatBusinessZonedTime`。

测试/合成数据/harness：

- `tests/fixtures/timeline.mjs`（新增）：A/B 两世界合成记录（R-101 两次改期与带 offset 发生时刻、R-103 partial 无节点、R-104 未知日期下一节点、R-107 无显式 next、R-105/R-106 已完成、R-108/109/110 背景滚动项）；可 `reset/revoke/grant/coverage/update` 的控制与订阅。
- `tests/integration/timeline.test.mjs`（新增）：10 个集成用例（见下）。
- `tests/browser/timeline.spec.ts`（新增）：5 个 Playwright 用例（见上）。
- `tests/harness/browser/app.tsx`、`style.css`、`vite.config.mts`：真实时间轴 UI/样式/合成桥（授权 query、SSE 合成失效事件、控制端点、reset 在关闭后重建 runtime 以隔离测试）。

文档：`docs/reports/WN-M3-ATLAS-TIMELINE.md`（本报告）。

## 关键独立预期与反例覆盖（集成测试 10 例）

1. 默认 active 列表与显式 completed/requirement 查询；A/B 世界隔离；隐藏/不存在目标统一 `unavailable`；旧 `requirements.read` 仍可用。
2. R-101 原计划 `12-18`、当前 `12-22`、两次变更（含发生 instant）、下一节点 `P3 Verification 2026-12-22`、P4 无日期不猜；R-104 显式无日期、R-107 无 next=`null`；R-103 partial 零节点仍可见且整体 quality partial。
3. 业务时区：`02:30Z→10:30 SGT`、`06:45Z→14:45 SGT`、`18:30Z→次日 02:30 SGT`、带 `+08:00` 原 instant、无 offset 返回空串；计划日期不改写。
4. partial/unknown 覆盖下已完成空范围仍返回非 complete 质量与限制码，不伪装完整空集。
5. 非法发生时刻（无 offset）、非法 plannedDate、非法 observedAt：省略字段并降 `invalid-source-record`；两个显式 next 节点歧义 → `null`（不按日期选最早）。
6. 撤权后旧/新句柄均不可用；重授权后旧句柄仍不可用、新句柄可读；旧 `requirements.read` 在撤权后返回空授权集合。注入 timeline 的撤权观察与旧句柄 fence。
7. 目的隔离：timeline 携带 `pageSize/continuation` 或非法 lifecycle → `invalid-request`；无 resolver → `unavailable`；未知写 capability → `unsupported`。
8. 隐藏/无关变化（B 的 R-102 标题）不改变 A 的时间轴版本；A 可见 R-101 标题变化改变版本。
9. **真实受管 R-101 store**：初始无改期时展示 Context seed 的 4 节点/下一节点 `Verification 2026-12-20`/证据 V1/V2 与 `observedAt`；经 `runtime.r101().applyReschedule(... occurredAt ...)` 执行两次 #49 真实改期 → 原计划 `12-18` 保持、当前 `12-22`、两次变更带发生时刻并渲染为 `10:30:00`/`14:45:00`；非法发生时刻拒绝且不改变结果；重复命令重放 `replayed:true` 不重复/不改变；旧 `r101View` 仍返回 `plannedDate:2026-12-22`；`requirements.context.read` 图保持 5 节点；B 查询不可用；`r101().revoke('A')` 后旧/新句柄不可用；关闭并在同库重启后 A 仍不可用。
10. 受管 R-101 改期不带 `occurredAt`：当前日期更新、变更仍记录但 `occurredAt` 字段不存在（未知，不猜）。

## 已知限制、未测项、残余风险与下一步

- **非独立验收**：本报告为实施方自测与候选交付，不签独立 PASS、M3 阶段或产品验收；独立复核需绑定 base `20424af…` 与最终候选 head 重跑并自行构造反例。
- **未接真实宿主/企业**：未运行 `tests/host/*` 真实 DSH 宿主探针、真实 native slot/IPC/权限或真实企业源/凭据/外网；浏览器 harness 是合成验收入口，不等同宿主验收。未测试真实 Windows 触控板/物理滚轮、真实主题矩阵/动效/500 行/长时间资源。
- **时间轴能力为独立只读 query，不是 #64 observe 订阅**：`workbench.timeline.read` 复用真实 `ViewClient.query` 授权、受管 store 与 Context 授权 fence，但未接入 #64 `observe()`/#65 `observeDelta()` 的 push/Delta 帧生命周期；浏览器 harness 用合成 SSE `changed/revoked/closed` 触发的失效→重新授权完整 query（后台更新保留数据/焦点/滚动，由 epoch/token 丢弃迟到响应）。因此不宣称 #64 push 实时交付或 Delta 连续性；#64/#65 原回归 224/224 保持。
- **未接 #62 时间轴续页**：`workbench.timeline.read` 对合成世界返回当前授权范围内的完整有界列表（fixture ≤10 项），拒绝混用分页字段以保持 purpose/token 隔离；`requirements.read` 的 #62 分页原语义与 27 例回归保持。若后续真实 500 行验收要求时间轴自身续页，需要另行接入有界 continuation/总预算并补充 UI 续页（不属本合成首版交付）。
- **注入 fixture 的撤权语义残余**：受管 R-101 走 store 权威 grant 与持久 context revision；注入 `ports.timeline` 的合成源在“已交付范围失去许可/观察到撤权”后永久 fenced（测试覆盖撤权期间查询及重授权）。若调用方在撤权后从未观察/查询旧句柄、直接重授权，纯注入端口无法从恒定外部策略证明历史撤权，旧句柄可能再次读到新基线；真实接入须以受管 store/可信授权 revision 为准并独立核验。未改 #61 既有全局假设。
- **R-101 store 加法变更**：新增可选 `occurredAt` 与加法表 `reschedule_time`；旧调用不传时行为不变（仅多一次可能的新表创建 `IF NOT EXISTS`），发生时间未知；`applyReadUnit`/`applyDelta` 产生的 event 在 `readTimelineSchedule` 中作为 occurrence 出现但无 `occurredAt`（未知），不会伪造发生时刻。已在 381 例集成中原 M2/R-101 断言全部保持。
- **UI 范围**：合成浏览器界面是列表式原位卡片 + 键盘/焦点/视口验收，不是完整 Atlas 时间轴引擎（无缩放/刻度/虚拟窗口/动画/Inspector/主题/完整 P2）；未改冻结 Atlas HTML/参考资产/权威设计/CI/根配置/锁文件，未新增依赖。
- **下一步建议**：提交候选供独立复核（含对 R-101 store 加法表/可选命令字段与注入/受管两条路径的反例）；若通过普通任务门禁再由 lead 汇总合流并决定后续真实宿主/Atlas 引擎接入或 #62 续页扩展。

## 结束时实际时间与可得用量

- 报告完成与交付时 Asia/Singapore 实际时间以最终回执 `Get-Date` 换算为准（约 2026-12-15 16:46–17:00 SGT，处于每日 02:00–20:00 窗口内，且早于 17:25 目标）。
- 可得用量：本会话/任务 token 数、费用与宿主并发额度计数 **Unknown**（宿主未向本实施会话暴露用量计量）；未新增外部请求/模型调用/依赖；本地验证实际耗时：完整集成约 27.5s、架构测试约 34.6s、浏览器 6 例约 5.3s。
