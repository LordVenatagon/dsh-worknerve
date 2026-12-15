# WorkNerve #61 · M3 授权需求关系与证据查询 · 交付与验证报告

## 任务与授权

- 任务：`WN-M3-CONTEXT-GRAPH` / [#61](https://github.com/LordVenatagon/dsh-worknerve/issues/61)，M3 首项；PR [#86](https://github.com/LordVenatagon/dsh-worknerve/pull/86)。
- 父目标：[#2 需求工作台](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。
- 授权：[常设授权 WN-STAGE-CONTINUE-20261215-r1](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7719924098)（相邻阶段连续推进）；[M2 #49 阶段验收通过](https://github.com/LordVenatagon/dsh-worknerve/issues/49#issuecomment-7719768586)（限 R-101 合成单写入者切片）。
- 执行身份：DSH 工程入口 root `lead`，唯一实施写入者；attempt `m3-context-graph-01`；分支 `codex/m3-context-graph`；工作区 `D:\itemPerson\dsh-worknerve`。初始基准 main `b80a36462fe59ba45f785321dbdc2a9c138a5b95`；最新 main `9705904e9f9563a457c7f5b73683e68903ab02fb`（PR #87 仅治理文档 28+/16−）已合入本候选分支形成 merge commit `a54774f65e1d502dabbb98fcf8e6b213e213bd14`，最终受审 head 为 `a54774f…`（base `9705904…`）；候选尚未合入 main，PR #86 仍为 OPEN draft。认领记录见 [#61 intake](https://github.com/LordVenatagon/dsh-worknerve/issues/61#issuecomment-7720064292)。
- 范围：一次有界的授权 Context 图查询、真实 ViewClient facade 接线、受管 R-101 store 的授权切点/合成事实接入、公开合成两世界输入与验证。仅合成数据；不涉及真实企业、凭据、#10 封存域、真实外发、发布或部署。本报告只交付 #61 工程证据，**不签发 M3 阶段验收或产品验收**。

## 原目标与本次交付

原读取仅返回需求 `id/title/plannedDate`。本交付新增能力 `requirements.context.read`（需显式 `requirementId`），从需求根节点沿**来源明确给出的已核实关系**返回授权可见子图：阶段/里程碑节点、关系边、最小证据、质量限制与内容版本。不从日期、标题或排序值推断缺失的阶段或下一节点。

真实入口：`createBackendRuntime(ports)` / `createManagedBackendRuntime({ports?, r101DatabasePath?})` 的 `openView(subject).query(...)` 与 `connectView(peer).query(...)`。非受管运行时由注入的 `ports.context` 可信读取源提供图；受管运行时配置 `r101DatabasePath` 时，新能力从 R-101 store 的合成阶段/关系/证据事实与权威 `grant/revoke` 读取，注入的 `ports.access` 只能进一步收窄、不能绕过 store 授权。旧 `requirements.read`、R-101 专用 `r101View/r101Source/r101Perception` 及 M2 持久行为不变。

## 设计对应（DD04 / J03 / J05）

| 原文要求 | 本次实现 |
| --- | --- |
| DD04 §2：可信 caller/当前授权；Context 是可重取授权投影，不建第二事实库 | 视图由可信 facade 按实际 subject/peer 绑定；新增纯域投影，图事实仅由注入源或 R-101 store 提供，不写图、不建第二事实权威。 |
| DD04 §2/§3、XCON-25：先授权子图、字段，再筛选/排序/计数；隐藏属性/路径不得成为 oracle | 先做需求级当前许可，再逐节点/边授权裁剪；仅从授权根沿授权边遍历。字段逐个授权后才进入输出和版本摘要；节点/边/证据计数只对裁剪后可见集合计数。排序只用公开稳定键 `id`，忽略源的 `rank/internalNote` 等隐藏字段。 |
| DD04 §3、XCON-29：缓存命中仍重验当前权限；准备结果与撤权并发；重授权不复活旧句柄 | Context 交付要求可信授权 fence（`contextRevision` 必须存在并随任何相关授权变化而改变）；缺失/非有效值即 fail closed。查询入口、投影后、缓存命中/写入前均有最终栅栏，复验粗粒度许可、修订、全部已交付资源/字段，再复核粗粒度许可与修订。缓存只在源原始版本与授权修订匹配且最终栅栏通过时复用。失效闩锁按句柄已交付 requirement 的作用域生效：已交付资源失去许可、已交付 requirement 粗粒度拒绝或真实撤权/栅栏失败会永久废掉句柄，重授权需新句柄；未交付目标级拒绝、无关新授权或畸形/暂时源失败不毒化其它已授权范围。 |
| DD04 §3：来源部分/未知不等于空完整；有界查询 | 质量返回 `complete/partial/unknown` 与安全限制码；已授权但无法映射的未知 kind/关系或无效字段标记 `invalid-source-record` 并使覆盖为 `partial`，隐藏的无效记录不影响输出/质量。固定上限 32 节点、64 边、深度 4、16 证据、8 条视图内缓存。预算在授权裁剪后适用。 |
| DD04 §4：为分页和时间轴提供同一授权查询入口 | facade 输出深冻结的稳定排序 `nodes/edges/evidence`、`counts`、`quality` 与内容 `version`；两世界公开 fixture 与独立期望随测试提供，供 #62/#64/#68 同契约联验。本项不实现续页或订阅。 |
| #61「接 #49 已验证授权切点与事实读取」 | 受管运行时从 R-101 store 读取 `context_node/context_edge/context_evidence` 合成事实并沿用 `grant/revoke`；`r101().revoke('A')` 在同一事务递增授权修订，旧/新句柄与重启后的新能力均不可读；注入测试夹具时 store 仍是权威。 |

新增/修改位置：

- `packages/contracts/src/view.ts`：新增 `RequirementContextResult`、节点/边/证据/质量/限制 DTO（含 `invalid-source-record`）、内部授权资源 `ContextResourceRef` 与 `ViewQueryResult`；既有 `ViewResult` 与 `requirements.read` 保持。
- `packages/worknerve/src/kernels/authorization/index.ts`：`RequirementAccess` 增加可选 `mayReadContext(subject, resource, context)` 与 `contextRevision(subject, context)`；`bindContextReader` 绑定主体/用途上下文；对注入源缺少细粒度钩子或 `contextRevision` 未提供可验证值时，Context 能力 fail closed，不把粗粒度需求许可当全图/全字段许可。既有 `requirements.read` 行为不变。
- `packages/worknerve/src/domains/context/graph.ts`：纯域授权裁剪、显式关系遍历、字段/证据投影、授权无效记录降级、有界预算、要求可信 revision 的最终交付栅栏、按已交付 requirement 追踪的句柄失效闩锁（最多 8 个已交付 scope）、内容版本、深冻结结果与有界缓存；无 IO/DB/宿主 import。
- `packages/worknerve/src/infrastructure/r101-store.ts`：新增 `context_state/context_node/context_edge/context_evidence` 合成表（独立于 M2 的 fact/evidence/journal 等）；`grant/revoke` 为权威，`revoke` 对实际删除 grant 的操作递增持久 `context_state.revision`；提供只读 `contextReadable/contextRevision/contextVersion/contextSnapshot` 窄方法。
- `packages/worknerve/src/capabilities/index.ts`、`packages/worknerve/src/composition/index.ts`：把新能力接到真实 `ViewClient`/ViewSessions；受管运行时若有 R-101 store 则由 store 构造 context source 与授权策略，否则使用显式注入的 `ports.context`；未提供源或异常时 fail closed；旧 R-101 专用入口行为不变。
- `packages/presentation/src/index.ts`、`tests/harness/browser/app.tsx`：因 `ViewClient.query` 返回联合结果，仅收紧既有 requirements 展示的类型守卫；未改 UI 行为。
- `tests/fixtures/context-graph.mjs`、`tests/integration/context-graph.test.mjs`：公开合成三世界输入/动态授权与 24 个集成用例（见下）。

## 公开结果、版本与授权语义

成功结果（`status: 'ok'`）字段：

```text
requirementId: string
version: "v1:" + 16 位十六进制（仅由授权可见内容 + quality 的规范序列计算，非加密版本）
quality: { coverage: "complete" | "partial" | "unknown", limitations: 安全限制码[] }
counts: { nodes, edges, evidence }       // 均为裁剪后的可见计数
nodes[]:  { id, kind, label?, state?, plannedDate? }
edges[]:  { id, from, to, relation }     // relation 仅 has-phase | next
evidence[]: { id, nodeId, label?, observedAt?, source?, version? }
```

- 节点/边/证据按公开 `id` 的稳定字符串序输出。`version` 不从原始源版本、隐藏节点/证据/字段或内部 `rank` 派生；源原始版本仅作内部缓存准入。`unavailable` 对未授权、无 grant、不存在目标、缺失上下文与最终栅栏失败统一；`unsupported` 仅用于未知能力；`cancelled/unavailable` 亦覆盖取消、关闭和失效 generation。
- **不可变交付**：成功结果在缓存/返回前递归 `Object.freeze`，调用方不能篡改缓存或后续命中；尝试修改节点标签、计数或数组会抛 `TypeError`，再次查询仍返回原值且 `snapshot` 仍为 1 次。
- **可信授权 fence 前提与最终栅栏**：`policy.revision()` 必须返回非空字符串或有限数值，且由可信 Authorization 实现在任何相关授权变化时更新；缺失/undefined/非法值在读取源之前返回 `unavailable`（不再提供无 revision 的交付模式）。在满足该契约时，投影后和缓存命中路径均执行「当前粗粒度许可 → revision → 全量可见资源/字段复验 → 再次粗粒度许可/revision」；栅栏失败即清缓存并返回 `unavailable`。查询钩子内触发撤权的直接/受管反例不再交付旧数据。**残余假设**：若访问策略违反契约提供恒定/欺骗性 revision 且恰在资源复验钩子内部改变许可，同步纯域无法从任意自定义策略获得原子性；该策略不属于可信 fence，未获独立安全保证，也不得据此声称覆盖任意撤权并发。受管 R-101 store 的 revision 由持久状态与事务更新，属于可信路径。
- **旧句柄失效（按已交付 scope）**：reader 保存本句柄每个已交付 requirement 的全部资源/字段引用（受 8 个已交付 scope 上限约束）。之后每次查询先复验所有已交付 scope 的当前资源许可；任一不再允许即永久失效并清缓存。对已交付 requirement 的粗粒度拒绝、或查询中栅栏失败，同样永久失效；即使重新授权，旧 `openView/connectView` 句柄仍为 `unavailable`，必须新开句柄。**未交付目标**的拒绝/不存在、仅增加无关 requirement 许可造成 revision 变化、或授权稳定时的暂时畸形快照，只影响该次目标查询/相应缓存，不清除其它已交付范围的可用性。
- **无效/未知授权记录**：已授权节点 kind 不在 `requirement/phase/milestone`、边 relation 不在 `has-phase/next`、已授权可选字段值无效（如非法日期/时间/版本）时，不把该记录当不存在并宣称完整：输出可投影部分并返回 `quality={coverage:"partial",limitations:["invalid-source-record"]}`；不暴露无效记录 ID 或计数。隐藏的无效记录在授权裁剪前被忽略，不影响输出、质量、预算或版本。

## 受管 R-101 store 权威接入

- `createManagedBackendRuntime({ r101DatabasePath })` 启动后 `openView('A').query(requirements.context.read R-101)` 从 store 合成事实返回与公开期望一致的阶段/边/证据（5 节点、4 边、2 证据、版本 `v1:7e6950fb3314fa5f`）；B 查询 `R-101`、A 查询 `R-102` 均为 `unavailable`。
- `runtime.r101().revoke('A')` 后：同一已打开句柄与新的 `openView('A')` 均 `unavailable`；关闭并重新打开同一数据库后 A 仍 `unavailable`，撤权修订已持久化。旧 `r101View('A').query(requirements.read)` 仍按 M2 行为拒绝。
- `createManagedBackendRuntime({ r101DatabasePath, ports: contextGraphFixture() })`：即使注入夹具仍允许 A 的 R-101（`fixture.access.mayRead('A','R-101') === true`），store `revoke('A')` 后旧/新句柄均被阻断，证明受管的 store grant 是权威，不由测试注入覆盖。
- R-101 store 的合成图与 M2 可写表分离；M2 原 83 个集成用例全部保持通过，`revoke` 的事务语义不变（仅实际删除 grant 时递增 context revision）。

## 两世界公开输入与独立可见期望

公开 fixture `tests/fixtures/context-graph.mjs` 提供 `R-101`（Release preparation）与 `R-102`（Intake review）合成图；预期值在测试中独立书写，不读取实现输出生成。

- **A（R-101 授权范围）**：可见 5 节点 `R-101, R-101-P1..P4`、4 条边 `E01..E04`、2 条证据 `V1,V2`；`P1=Design/done/2026-12-10`，`P2=Implementation/current/2026-12-18`，`P3=Verification/next/2026-12-20`，`P4=Release decision/later/2026-12-22`；quality complete，counts `{5,4,2}`，内容版本 `v1:7e6950fb3314fa5f`。下一节点通过显式 `next` 边由当前 `P2` 指向 `P3`，不以日期推断。
- **B（R-102 授权范围）**：只可见 `R-102, R-102-P1`、1 边、1 证据；查询 `R-101`、`R-999` 与 A 查询 `R-102` 均为同一 `unavailable`，且 denied/unknown 查询不触碰源 `version/snapshot`（stats 为 0）。被拒绝的句柄会失效，独立新句柄可读其自己的 R-102。
- **C（隐藏中间桥）**：C 获准根 `R-101`、`P1`、`P3`、`P4` 及全部边，但 `P2` 不可见。两世界输出均为 `R-101 + R-101-P1`、仅 `E01`、0 证据、counts `{2,1,0}`、版本 `v1:d0de41d62402a674`；`P3/P4` 不因个别授权或下游边存在而绕过隐藏中间节点，输出不含隐藏节点标识。
- **D（字段级裁剪）**：D 可见 R-101 节点/边/证据，但拒绝 `P3.plannedDate` 与 `V2.version`。输出仍 5 节点/4 边/2 证据，`P3` 无 `plannedDate`、`V2` 无 `version`，版本 `v1:16d20dcef7204971`。
- **隐藏噪声世界 W1 vs W2**：W1 含 1 个隐藏节点/边/证据；W2 含 40 个隐藏节点/边、20 条挂在可见 `P2` 上的隐藏证据，其中一个隐藏节点为未知 kind、隐藏边为未知 relation、隐藏证据时间/版本非法且 `rank` 排在可见数据之前；标签、计划日期、rank 与原始源版本（W1 41 / W2 842）均不同。A、B、C 在 W1/W2 的公开输出、counts、quality、错误与 version 完全相同；A 不出现 `HIDDEN`/受限来源，无 `invalid-source-record` 或预算限制。D 的隐藏字段值变化由下述 W3 验证。
- **字段值世界 W3**：W3 将 `P3.plannedDate` 改为 `2026-12-31`、`V2.version` 改为 99。D（这两字段均不可见）W1 与 W3 输出及版本完全相同（`v1:16d20dcef7204971`）；A 的版本变为 `v1:372d09e611c72f74` 且显示新值，证明可见变化更新版本、仅隐藏字段变化不更新。
- **部分/未知来源**：`partial` 返回 `{partial, ["source-partial"]}`，`unknown` 返回 `{unknown, ["source-unknown"]}`，版本随质量改变且不等于 complete；源 `snapshot` unavailable 时整体 `unavailable`，不返回空完整。
- **无效授权源**：授权包含未知 kind `task`、未知 relation `depends-on`、非法 `plannedDate` 与非法 `observedAt` 时返回可投影的 root/P1、合法字段与 evidence 其余字段，`quality={partial, ["invalid-source-record"]}`，不静默宣称 complete；对应的隐藏无效记录在 W1/W2 对照中不改变 complete 输出。
- **预算**：授权 40 个后继节点和 20 条挂在可见根上的证据时，输出恰为 32 节点、31 边、16 证据，quality `{partial, ["node-budget","evidence-budget"]}`；深度上限示例输出根+4 层共 5 节点/4 边并报告 `{partial, ["depth-budget"]}`。隐藏节点/证据不占预算已在 W2 验证。

## 缓存、撤权与句柄轨迹

- **命中与根撤权**：首次 A 查询源 `version` 1 次、`snapshot` 1 次；第二次相同查询 `version` 2 次、`snapshot` 仍 1 次（命中视图内有界缓存）且输出相同。撤销 A 对 `R-101` 的需求许可后旧句柄查询在源读取前返回 `unavailable`，`snapshot` 仍 1 次；即使重新授予旧句柄仍永久 `unavailable`，新句柄读取当前授权结果。
- **细粒度证据撤权**：保留根许可但撤销 A 对可见证据 `V2`：旧句柄因已交付资源不再允许而永久失效（不重建、不返回旧缓存）；新开句柄返回仅 `V1`、counts `{5,4,1}`、版本改变。无有效 `contextRevision` 的访问策略直接 fail closed，不读取/交付数据，不再存在“无 revision 重建模式”。
- **查询中撤权**：在投影期间由授权钩子触发证据或根撤权，直接与受管 facade 首次查询均被最终栅栏丢弃并返回 `unavailable`，不写缓存、不交付旧节点/证据；旧句柄保持失效。独立复核首轮反例纳入回归；第二轮 R1 指出的无 revision/欺骗性恒定 revision 窗口由上述可信 fence 前提与 fail-closed 契约处置，并明确披露残余假设。
- **多需求已交付历史与不毒化**：同一测试句柄（revision 保持常量以单独检验历史复验）依次交付 `R-1`、`R-2` 后撤销 `R-1` 的证据，再次查 `R-1` 或 `R-2` 均永久 `unavailable`，新句柄读取无该证据的当前结果。对未交付 `R-102`/不存在 ID 的拒绝不使之后同句柄读取自身 `R-101`/`R-102` 失败；无关新增授权导致 revision 变化时旧句柄仍可重建读取未受影响的已交付范围；稳定授权下的暂时畸形快照只使当次查询 `unavailable`，源恢复后同句柄可读。
- **不可变缓存**：深冻结结果不能由调用方修改；尝试改标签/计数/数组抛 `TypeError`，随后缓存命中仍返回原始内容且 `snapshot` 计数不增。
- **路径/生命周期**：通过 `connectView(peer)` 绑定的 `destination/scope` 传入授权读取；直接 `openView` 在配置 peer-only 后拒绝，未知 peer 不连接；撤销/重授后旧 peer 句柄不复活，新 `connectView` 才可读；运行时关闭后旧视图返回 `unavailable`，排队前取消返回 `cancelled` 且不读源。

## 验证命令与结果

环境：Windows 11 / Node 26.15.0；本机 pnpm shim 仍损坏，使用等价直接入口，锁定 `pnpm` 流程由 PR CI 复核。整改后的最终候选实跑：

| 命令 | 结果 |
| --- | --- |
| `node node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | PASS，4 项目 |
| `node --test tests/integration/context-graph.test.mjs` | PASS，27/27（facade、store 权威/撤权、A/B/C/D、两世界、无效授权源、预算、查询中撤权、缓存不可变、句柄闩锁/非毒化/多需求已交付历史、peer/关闭） |
| `node --test tests/integration/*.test.mjs` | PASS，110/110（原 83 + 新 27；M2 全部保持） |
| `node scripts/check-architecture.mjs`；`node --test tests/architecture/*.test.mjs` | PASS，源码/产物边界退出 0；架构 36/36 |
| `node node_modules/typescript-native/bin/tsc -p tsconfig.json`；`... -p tests/harness/browser/tsconfig.json` | PASS，退出 0 |
| `node_modules/.bin/vitest.cmd run tests/foundation` | PASS，2 文件 / 18 例 |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | PASS，8/8 |
| `node --test scripts/tests/*.test.mjs` | PASS，49/49 |
| `node tests/harness/main.mjs` | PASS，A 得 `R-101 Release preparation · 2026-12-18`，B 得 `R-102 Intake review · 2026-12-21` |
| `git diff --check`；生产源码/断言恢复检查 | PASS，无空白错误；变异后源码与构建已恢复 |

未运行：浏览器 Playwright 实跑、真实 DSH 宿主探针、真实企业/凭据、网络外发、发布/部署；`--handover` 仍为 M1 历史固定候选的 `blocked/formalExit=unverified`（沿用 M2 报告核实结论，本 PR 不改治理机制）。这些不记为通过或 M3 退出依据。

## 变异敏感性（整改后实跑）

集成用例消费 `packages/*/dist`，每项变异后重建并运行 `context-graph.test.mjs`，随后恢复源码重建（最终构建退出 0）：

| 变异 | 结果 |
| --- | --- |
| 跳过节点授权裁剪（隐藏节点进入投影） | FAIL：两世界/隐藏桥等用例失败 |
| 跳过证据授权裁剪 | FAIL：A 基线、两世界、字段、缓存撤权等多例失败 |
| 绕过 `plannedDate` 字段授权 | FAIL：D 输出泄漏字段，结果/版本不符 |
| `version` 直接暴露原始源版本 | FAIL：W1/W2 及多例版本不等 |
| 移除投影后的最终授权栅栏 | FAIL：直接/受管查询中证据撤权、根撤权四例失败，旧数据被交付 |
| 撤权失效闩锁不锁存旧句柄 | FAIL：无 revision 旧句柄、查询中撤权后旧句柄复活等三例失败 |
| 结果不做深冻结 | FAIL：不可变/污染缓存用例失败 |
| 绕过受管 R-101 store 的 grant 检查（`contextReadable` 忽略 grant） | FAIL：store 撤权与注入 fixture 仍以 store 为权威两例失败 |

以上变异均在临时修改生产源码后恢复，不提交变异实现，不降低任何原断言。

## 独立复核与整改记录

- **首轮（新上下文独立复核，绑定 base `b80a364` / head `640619f`）：NEEDS_REVISION（仅工程复核，不签验收）。** 复核者独立实跑 24 项要求/反例探针确认正常路径、授权裁剪顺序、两世界、预算、类型/构建边界通过，但发现：
  - F1 high：查询进行中撤权仍交付旧投影并缓存旧 revision；缺最终交付栅栏。
  - F2 medium：撤权后再授权会复活同一旧视图/连接句柄；缺失效闩锁。
  - F3 medium：缓存返回可变对象，调用方篡改污染后续命中；结果未冻结/克隆。
  - F4 medium：授权可见的未知 kind/关系/无效字段被静默丢弃仍报 complete。
  - F5 high：新能力未接 R-101 store 的权威 grant/revoke 与事实读取；`r101().revoke('A')` 后新入口仍可读。
  - F6 low：报告对 XCON-29 并发/重授权与 #49 接线的表述不足。
- **第一轮整改（head `cecf53a`）**：F1 增加投影后/缓存命中/缓存写入前最终栅栏及直接/受管查询中撤权回归；F2 在 reader 增加永久失效闩锁（授权修订、已交付资源复验），旧句柄不复活、需新句柄；F3 对成功结果递归 `Object.freeze` 并加篡改反例；F4 新增 `invalid-source-record` 限制并让授权无效记录降级为 partial，隐藏无效记录仍无影响；F5 在 R-101 store 新增合成 Context 表与持久 context revision，由受管运行时从 store 构造 source/授权策略，store grant 为权威且 revoke 阻断旧/新句柄与重启，M2 回归全部保持；F6 更新报告。
- **第二轮独立复核（同一新上下文复核者重新绑定 head `cecf53a`，实跑 24/24、集成 107/107 与新建反例）：NEEDS_REVISION。** F3/F4/F5 确认关闭；F1/F2 有残余、另发现过度失效回归与新报告/边界项：
  - R1 high：无 `contextRevision` 或 revision 恒定的自定义策略，在最终 `canDeliver` 钩子内撤权仍可首次交付旧证据；要求可信 revision fence 或 fail closed并披露，不得绝对宣称任意策略并发安全。
  - R2 medium：无 revision 变化的多需求句柄只保留最后一次 `lastDelivered`，先前已交付 requirement 的资源撤权未被闩锁；须按 requirement 保存/累计全部已交付引用。
  - R3 medium：将未交付目标级拒绝、无关新增授权 revision 变化、暂时畸形快照都当成整句柄失效，破坏“拒绝探针后同句柄读自有范围”的契约；须限定失效为已交付/已绑定范围真实撤权。
  - R4 low：报告绝对表述被 R1/R2 反证，且需披露 store 内授权是 requirement 级、细粒度裁剪依赖外部 `mayReadContext`，`context_state.version` 为固定种子版本、未来图写入 API 必须同步递增。
- **第二轮整改（本报告提交所在候选）**：Context 交付改为强制要求可信 `contextRevision`（缺失/非法在读取源前 `unavailable`），不再支持无 revision 交付模式；最终栅栏保留并在报告明确残余假设——恒定/欺骗性 revision 属违反契约，不宣称任意自定义策略的并发原子性。reader 改为 `delivered: Map<requirementId, refs[]>`（最多 8 个已交付 scope），每查询复验全部已交付引用；未交付目标拒绝/无关 revision/暂时源畸形不毒化句柄，真实已交付资源损失、已交付 requirement 撤权或栅栏失败才永久失效。新增/替换无 revision fail-closed、多需求已交付历史、无关授权/拒绝非毒化、暂时畸形恢复等回归（现 27 例）。报告同步 R4/store 粒度说明。
- **最终独立复核（同一新上下文复核者重新绑定 head `a54774f`，base `9705904`）：PASS（仅工程复核，不签 #61 工程/阶段/产品验收）。** 独立确认 R1–R4 全部关闭、首轮 F1–F6 最终关闭、无阻断合流的新 findings。独立实跑 context 27/27、集成 110/110、架构检查 exit0/36、根/browser tsc exit0、foundation 18/18、handover 8/8、governance 49/49、harness PASS、内存重建与磁盘 4 包逐字节一致；重放默认 revision 投影期/最终 `canDeliver` 内撤权均被拦截、无 revision 与非法 revision fail closed、多需求已交付历史、目标级拒绝/无关授权/暂时畸形不毒化、store revoke/重启/旧 M2 写路径及 8-scope 上限均符合报告。独立复核的残余假设：恒定/欺骗性 revision 仍违反可信 fence 契约（报告已披露，不宣称任意恶意策略原子性）；store 自身授权 requirement 级；`context_state.version=7` 为固定不可变种子；未来真实外部授权存储接入前须独立核验 revision 事务/线性化。最终 head 的 PR CI 由整合入口读回；本回填提交仅更新报告回执，逻辑与测试零变化，增量确认及合流回执待由整合入口记录在 PR #86 与 #61。

## 已知边界、Not Run 与后续承接

- 本项只覆盖有界 Context 图查询、视图内缓存与句柄失效/失效栅栏；分页/continuation/token、增量 Delta、快照订阅/重连、跨视图已读、个人持续风险分别由 #62/#60/#64/#65/#70 等后续任务承接，均未在本 PR 实现或宣称通过。
- 受管 store 的图事实为 `R-101` 合成种子，证据来源为 `synthetic-ci`；未接真实企业平台、真实 Adapter、外部授权存储、真实宿主或持久图查询数据库。真实身份/目的地/撤权同步仍依赖后续宿主与治理实证。store 自身授权粒度为 requirement 级（`grant/revoke`）；节点/边/证据/字段级更细裁剪仅在调用方提供 `ports.access.mayReadContext` 时进一步收窄，仅 store 的合成切片不宣称细粒度 ACL。`context_state.version` 是当前不可变种子的固定版本；未来若增加图写入 API 必须与图变更同事务递增版本。
- **可信 revision 契约残余**：Context 交付在缺少有效授权 revision 时 fail closed；若未来接入的 `RequirementAccess` 实现提供恒定或欺骗性的 `contextRevision`（违反接口契约）且在访问钩子内并发改变许可，本纯域同步栅栏不提供对该恶意/错误策略的原子性保证。真实授权存储接入前须独立核验 revision 的事务/线性化性质；本报告不将默认/受管 fixture 的通过扩展为任意策略的并发安全证明。
- 预算上限为合成查询保护值，不是性能 SLA；未测大图延迟/内存/并发吞吐，未做真实多进程或跨节点一致性。
- 未改 rc.2 冻结 schema、协议/设计基准、CI、根配置/锁文件、M1/M2 记录或治理脚本；无新增依赖。
- 回退：revert 本 PR 即恢复旧 `requirements.read`/R-101 行为与旧 store schema（新增表为加法且无迁移依赖）；无外部持久迁移。M3 阶段验收、真实企业、发布/部署均未签发；下一步为整改候选独立复核、适用 CI 与 DEV-MAIN-1 合流，再由维护者/阶段流程决定后续。
