# WorkNerve #61 · M3 授权需求关系与证据查询 · 交付与验证报告

## 任务与授权

- 任务：`WN-M3-CONTEXT-GRAPH` / [#61](https://github.com/LordVenatagon/dsh-worknerve/issues/61)，M3 首项。
- 父目标：[#2 需求工作台](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。
- 授权：[常设授权 WN-STAGE-CONTINUE-20261215-r1](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7719924098)（相邻阶段连续推进）；[M2 #49 阶段验收通过](https://github.com/LordVenatagon/dsh-worknerve/issues/49#issuecomment-7719768586)（限 R-101 合成单写入者切片）。
- 执行身份：DSH 工程入口 root `lead`，唯一实施写入者；attempt `m3-context-graph-01`；分支 `codex/m3-context-graph`；工作区 `D:\itemPerson\dsh-worknerve`；基准 main `b80a36462fe59ba45f785321dbdc2a9c138a5b95`。认领记录见 [#61 intake](https://github.com/LordVenatagon/dsh-worknerve/issues/61#issuecomment-7720064292)。
- 范围：一次有界的授权 Context 图查询、真实 ViewClient facade 接线、公开合成两世界输入与验证。仅合成数据；不涉及真实企业、凭据、#10 封存域、真实外发、发布或部署。本报告只交付 #61 工程证据，**不签发 M3 阶段验收或产品验收**。

## 原目标与本次交付

原读取仅返回需求 `id/title/plannedDate`。本交付新增能力 `requirements.context.read`（需显式 `requirementId`），从需求根节点沿**来源明确给出的已核实关系**返回授权可见子图：阶段/里程碑节点、关系边、最小证据、质量限制与内容版本。不从日期、标题或排序值推断缺失的阶段或下一节点。

真实入口：`createBackendRuntime(ports)` / `createManagedBackendRuntime({ports})` 的 `openView(subject).query(...)` 与 `connectView(peer).query(...)`。`ports.context` 是新的可信读取源端口；`ports.access` 沿用并扩展既有 Authorization kernel。旧 `requirements.read`、R-101 专用 `r101View/r101Source/r101Perception` 及持久存储行为不变；新增能力在没有 `ports.context` 或没有细粒度 Context 授权时返回 `unavailable`。

## 设计对应（DD04 / J03 / J05）

| 原文要求 | 本次实现 |
| --- | --- |
| DD04 §2：可信 caller/当前授权；Context 是可重取授权投影，不建第二事实库 | 视图由可信 facade 按实际 subject/peer 绑定；新增纯域投影，原始图仅由注入的 `RequirementContextSource` 提供，不写库、不建事实副本。 |
| DD04 §2/§3、XCON-25：先授权子图、字段，再筛选/排序/计数；隐藏属性/路径不得成为 oracle | 先做需求级当前许可，再逐节点/边授权裁剪；仅从授权根沿授权边遍历。字段逐个授权后才进入输出和版本摘要；节点/边/证据计数只对裁剪后可见集合计数。排序只用公开稳定键 `id`，忽略源的 `rank/internalNote` 等隐藏字段。 |
| DD04 §3、XCON-29：缓存命中仍重验当前权限；旧权限数据不得交付 | 每次查询先检查需求级当前许可；缓存仅当源原始版本与可信 `contextRevision` 都匹配且仍可通过当前资源/字段复验时复用。根撤权在版本/快照读取前阻断；细粒度撤权使 revision 改变或复验失败，缓存失效并重建。无授权 revision 钩子时不复用缓存，每次按当前权限重建。 |
| DD04 §3：来源部分/未知不等于空完整；有界查询 | 质量返回 `complete/partial/unknown` 与安全限制码 `source-partial/source-unknown/node-budget/edge-budget/depth-budget/evidence-budget`；固定上限 32 节点、64 边、深度 4、16 证据、8 条视图内缓存。预算在授权裁剪后适用，隐藏节点/证据不占预算、不改变限制。 |
| DD04 §4：为分页和时间轴提供同一授权查询入口 | facade 输出稳定排序的 `nodes/edges/evidence`、`counts`、`quality` 与内容 `version`；两世界公开 fixture 与期望可见子图随测试提供，供 #62/#64/#68 同契约联验。本项不实现续页或订阅。 |
| J03/J05 XCON-29：准备结果/缓存与撤权并发、重授权不复活旧句柄 | 本项覆盖查询结果的缓存命中/撤权、连接 peer 绑定/断开、运行时关闭后的旧视图拒绝；长订阅/快照重取、旧 cursor/frame 生命周期分别归 #62/#64/#65，未在本次宣称完成。 |

新增/修改位置：

- `packages/contracts/src/view.ts`：新增 `RequirementContextResult`、节点/边/证据/质量/限制 DTO、内部授权资源 `ContextResourceRef` 与 `ViewQueryResult`；既有 `ViewResult` 与能力名保持。
- `packages/worknerve/src/kernels/authorization/index.ts`：`RequirementAccess` 增加可选 `mayReadContext(subject, resource, context)` 与 `contextRevision(subject, context)`；`bindContextReader` 绑定主体/用途上下文并 fail closed（缺少细粒度钩子时拒绝 Context 资源，不把粗粒度需求许可当全图/全字段许可）。
- `packages/worknerve/src/domains/context/graph.ts`：纯域授权裁剪、显式关系遍历、字段/证据投影、有界预算、质量/版本与有界缓存；无 IO/DB/宿主 import。
- `packages/worknerve/src/capabilities/index.ts`、`packages/worknerve/src/composition/index.ts`：把新能力接到真实 `ViewClient`/ViewSessions；未提供 context 端口或端口异常时 fail closed。
- `packages/presentation/src/index.ts`、`tests/harness/browser/app.tsx`：因 `ViewClient.query` 返回联合结果，仅收紧既有 requirements 展示的类型守卫；未改 UI 行为。
- `tests/fixtures/context-graph.mjs`、`tests/integration/context-graph.test.mjs`：公开合成三世界输入/动态授权与 14 个集成用例（见下）。

## 公开结果与版本语义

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

节点/边/证据按公开 `id` 的稳定字符串序输出。`version` 不从原始源版本、隐藏节点/证据/字段或内部 `rank` 派生；源原始版本仅作内部缓存准入。`unavailable` 对未授权、无 grant、不存在目标与缺失上下文统一；`unsupported` 仅用于未知能力；`cancelled/unavailable` 亦覆盖取消、关闭和失效 generation。

## 两世界公开输入与独立可见期望

公开 fixture `tests/fixtures/context-graph.mjs` 提供 `R-101`（Release preparation）与 `R-102`（Intake review）合成图。预期值在测试中独立书写，不读取实现输出生成。

- **A（R-101 授权范围）**：可见 5 节点 `R-101, R-101-P1..P4`、4 条边 `E01..E04`、2 条证据 `V1,V2`；`P1=Design/done/2026-12-10`，`P2=Implementation/current/2026-12-18`，`P3=Verification/next/2026-12-20`，`P4=Release decision/later/2026-12-22`；quality complete，counts `{5,4,2}`，实际内容版本 `v1:7e6950fb3314fa5f`。下一节点通过显式 `next` 边由当前 `P2` 指向 `P3`，不以日期推断。
- **B（R-102 授权范围）**：只可见 `R-102, R-102-P1`、1 边、1 证据；查询 `R-101`、`R-999` 与 A 查询 `R-102` 均为同一 `unavailable`，且 denied/unknown 查询不触碰源 `version/snapshot`（stats 为 0）。
- **C（隐藏中间桥）**：C 获准根 `R-101`、`P1`、`P3`、`P4` 及全部边，但 `P2` 不可见。两世界输出均为 `R-101 + R-101-P1`、仅 `E01`、0 证据、counts `{2,1,0}`、版本 `v1:d0de41d62402a674`；`P3/P4` 不因个别授权或下游边存在而绕过隐藏中间节点。输出不含 `R-101-P2`/`R-101-P3` 标识。
- **D（字段级裁剪）**：D 可见 R-101 节点/边/证据，但拒绝 `P3.plannedDate` 与 `V2.version`。输出仍 5 节点/4 边/2 证据，`P3` 无 `plannedDate`、`V2` 无 `version`，版本 `v1:16d20dcef7204971`。
- **隐藏噪声世界 W1 vs W2**：W1 含 1 个隐藏节点/边/证据；W2 含 40 个隐藏节点/边、20 条挂在可见 `P2` 上的隐藏证据，其 ID/`rank` 排在可见数据之前，标签、计划日期、rank 与原始源版本（W1 41 / W2 842）均不同。A、B、C 在 W1/W2 的公开输出、counts、quality、错误与 version 完全相同；A 不出现 `HIDDEN`/受限来源，也无预算限制。D 的隐藏字段值变化由下述 W3 单独验证。
- **字段值世界 W3**：W3 将 `P3.plannedDate` 改为 `2026-12-31`、`V2.version` 改为 99。D（这两字段均不可见）W1 与 W3 输出及版本完全相同（`v1:16d20dcef7204971`）；A 的版本变为 `v1:372d09e611c72f74` 且显示新值，证明可见变化会更新版本、仅隐藏字段变化不会。
- **部分/未知来源**：`partial` 返回 quality `{partial, ["source-partial"]}`，`unknown` 返回 `{unknown, ["source-unknown"]}`，版本随质量改变且不等于 complete；源 `snapshot` unavailable 时整体 `unavailable`，不返回空完整。
- **预算**：授权 40 个后继节点和 20 条挂在可见根上的证据时，输出恰为 32 节点、31 边、16 证据，quality `{partial, ["node-budget","evidence-budget"]}`；深度上限示例输出根+4 层共 5 节点/4 边并报告 `{partial, ["depth-budget"]}`。隐藏节点/证据不占预算已在 W2 对照验证。

## 授权缓存与撤权轨迹

- 首次 A 查询：源 `version` 1 次、`snapshot` 1 次，返回 `v1:7e6950fb3314fa5f`；第二次相同查询：`version` 2 次、`snapshot` 仍 1 次（命中视图内有界缓存）且输出相同。
- 撤销 A 对 `R-101` 的需求许可后第三次查询：在源 `version/snapshot` 前返回 `unavailable`，`snapshot` 仍 1 次，旧缓存内容不交付。
- 保留根许可但撤销 A 对可见证据 `V2`：`contextRevision` 变化使缓存失效并重建，`snapshot` 2 次，结果仍 ok 但 evidence 仅 `V1`、counts `{5,4,1}`、版本改变。
- 不提供 `contextRevision` 钩子的访问策略：不跨查询复用缓存，三次查询 `snapshot` 分别为 1/2/3；撤销 `V2` 后 rebuilt 输出同样裁掉证据，未返回陈旧缓存。
- 通过 `connectView(peer)` 绑定的 `destination/scope` 传入授权读取；直接 `openView` 在配置 peer-only 后拒绝，未知 peer 不连接；运行时关闭后旧视图返回 `unavailable`，排队前取消返回 `cancelled` 且不读源。

## 验证命令与结果

环境：Windows 11 / Node 26.15.0；本机 pnpm shim 仍损坏，使用等价直接入口，锁定 `pnpm` 流程由 PR CI 复核。最终候选在提交前实跑：

| 命令 | 结果 |
| --- | --- |
| `node node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | PASS，4 项目 |
| `node --test tests/integration/context-graph.test.mjs` | PASS，14/14（direct/managed facade、A/B/C/D、两世界、预算、缓存撤权、peer/关闭） |
| `node --test tests/integration/*.test.mjs` | PASS，97/97（原 83 + 新 14） |
| `node scripts/check-architecture.mjs`；`node --test tests/architecture/*.test.mjs` | PASS，源码/产物边界退出 0；架构 36/36（含冻结资产/工作流守卫） |
| `node node_modules/typescript-native/bin/tsc -p tsconfig.json`；`... -p tests/harness/browser/tsconfig.json` | PASS，退出 0 |
| `node_modules/.bin/vitest.cmd run tests/foundation` | PASS，2 文件 / 18 例 |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | PASS，8/8 |
| `node --test scripts/tests/*.test.mjs` | PASS，49/49 |
| `node tests/harness/main.mjs` | PASS，A 得 `R-101 Release preparation · 2026-12-18`，B 得 `R-102 Intake review · 2026-12-21` |
| `git diff --check`；生产源码/断言恢复检查 | PASS，无空白错误；变异后源码与构建已恢复 |

未运行：浏览器 Playwright 实跑、真实 DSH 宿主探针、真实企业/凭据、网络外发、发布/部署；`--handover` 仍为 M1 历史固定候选的 `blocked/formalExit=unverified`（沿用 M2 报告核实结论，本 PR 不改治理机制）。这些不记为通过或 M3 退出依据。

## 变异敏感性与反例（本轮实跑）

集成用例消费 `packages/*/dist`，每项变异后重建并运行 `context-graph.test.mjs`，随后恢复源码重建（最终构建退出 0）：

| 变异 | 结果 |
| --- | --- |
| 跳过节点授权裁剪（隐藏节点进入投影） | FAIL：隐藏中间桥用例与缺少细粒度授权 fail-closed 用例失败 |
| 跳过证据授权裁剪 | FAIL：A 基线、两世界、字段、缓存/撤权等多例失败，隐藏证据泄漏或计数改变 |
| 跳过 `plannedDate` 字段授权 | FAIL：D 输出泄漏字段，版本与期望不一致 |
| `version` 直接暴露原始源版本 | FAIL：W1/W2 及多例版本不等 |
| 缓存命中绕过授权修订与资源复验 | FAIL：撤销 `V2` 后仍返回旧 evidence/旧版本 |
| 细粒度钩子缺失时退回粗粒度许可 | FAIL：无钩子用例以及隐藏桥/字段/两世界多例失败 |

以上变异均在临时修改生产源码后恢复，不提交变异实现，不降低任何原断言。

## 已知边界、Not Run 与后续承接

- 本项只覆盖有界 Context 图查询与视图内缓存；分页/continuation/token、增量 Delta、快照订阅/重连、跨视图已读、个人持续风险分别由 #62/#60/#64/#65/#70 等后续任务承接，均未在本 PR 实现或宣称通过。
- 关系/证据源当前为公开合成输入端口，未接真实企业平台、真实 Adapter 或持久图数据库；真实身份/目的地/撤权同步仍依赖后续宿主与治理实证。
- 预算上限为合成查询保护值，不是性能 SLA；未测大图延迟/内存/并发吞吐，未做真实多进程或跨节点一致性。
- 未改 rc.2 冻结 schema、协议/设计基准、CI、根配置/锁文件、M1/M2 记录或治理脚本；无新增依赖。
- 回退：revert 本 PR 即恢复旧 `requirements.read` 契约与 R-101 行为；无迁移/持久状态。M3 阶段验收、真实企业、发布/部署均未签发；下一步为本候选独立复核、适用 CI 与 DEV-MAIN-1 合流，再由维护者/阶段流程决定后续。

## 独立复核

待新上下文独立复核者绑定最终 head 审查；实施者不自审签发。复核结论与合流回执将回填 PR 与 #61。
