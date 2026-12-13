# WorkNerve #50 · M1 基础交付与接手验证

**2026-12-13 复核仍未通过。** [全项目对账与可复现反例](PROJECT-DESIGN-AUDIT.md) 补充主线实跑、关闭与版本号错误、合成连接及仓储缺口。DSH Web 与 Loader 在隔离环境复跑通过。#37 原范围验收保留，#49 仍暂停。

**2026-12-12 复核结论：阶段退出受阻。** #54 和 #56 已合入主线。当前可复跑合成消费、运行时和浏览器验证。项目存储接口仍缺最小事务的接手证据，驱动回滚测试只覆盖驱动。见[本次复跑](#2026-12-12--主线合成接手复跑)和[剩余证据](#阶段决定所需的剩余证据)。M2 保持暂停。

## 2026-12-11 · #56 合入前的历史交接

**本轮 #50 本地验收通过。维护者确认以 DSH Web 的独立复跑作为宿主验收依据，Electron 桌面验证后置。M2 继续暂停。**

| 你需要判断的事 | 当前状态 |
| --- | --- |
| 主线已经有什么？ | #37 原有的工程骨架已验收。#50 的第一部分，也就是 rc.2 数据校验，已由 #54 合入主线。 [原验收 #47](https://github.com/LordVenatagon/dsh-worknerve/pull/47) · [校验器 #54](https://github.com/LordVenatagon/dsh-worknerve/pull/54) |
| 这次实际做成了什么？ | 本地代码能启动、取消、释放和恢复运行资源。真实 SQLite 经过事务回滚和进程退出后的恢复测试。Chrome 里 A 只能看到 R-101，B 只能看到 R-102。真实 DSH Web 已加载 WorkNerve 前后端，授权请求取得 R-101，匿名请求被拒绝，卸载同时清理界面和后端。 |
| #50 现在是什么状态？ | 本地候选已按本轮范围通过。GitHub 上的 #50 尚待交付登记。Electron 桌面专属验证为维护者批准后置。 |
| 成果放在哪里？能否从 GitHub 接手？ | 从任务分支 `codex/m1-foundation-coverage-local-current` 接手。本轮验证基准为 `904209d`，候选提交以该分支记录为准。 [任务分支](https://github.com/LordVenatagon/dsh-worknerve/tree/codex/m1-foundation-coverage-local-current) |
| 现在需要做决定吗？ | 当前按要求暂停。M2 的恢复条件是 #50 完成适用的独立验收并获得维护者明确恢复指令。 [#50](https://github.com/LordVenatagon/dsh-worknerve/issues/50) · [M2 #49](https://github.com/LordVenatagon/dsh-worknerve/issues/49) |

## 本轮验收决定

2026-12-11 维护者确认，本轮采用 DSH Web 的真实前后端装配及独立复跑作为 #50 宿主验收依据。Electron 与 Web 共用 DSH 的 Web 客户端，桌面专属载入、身份传递和卸载在需要交付 Electron 路径时另验。

**通过**

- 独立 Chrome 演示。合成用户 A 只见 R-101，B 只见 R-102，切换身份、取消和退订均通过。
- DSH Web 实际宿主。使用 DSH 0.2.2-rc.5 随附的 CLI、Cordis 和 Web 前端。受管模块经真实加载器装载，在 DSH 的 React renderer 内运行 hooks。持本地启动凭证的浏览器经 Connection 验证后调用 WorkNerve 后端，显示 R-101；匿名请求返回 401，URL 尝试切换身份返回 400。用 Loader 移除测试插件后，界面槽位、React effect 和后端资源均被清理，原请求路径停止交付探针数据。

**批准后置**

- Electron 桌面壳独有的载入、身份传递和卸载仍未运行。由 J04 的宿主工作轨在需要交付 Electron 路径时承接，届时使用获准且已进入工作区的桌面测试会话；完整撤权排序和不可逆交付仍归原 H2 和后续阶段门禁。探针把获准连接固定当作合成主体 A，并未验证两个宿主身份到业务主体的绑定。 [J04/J05](../architecture/software/ENGINEERING.md) · [DSH 桌面载入说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.md)

已用全局 Chrome DevTools MCP 1.16.0 实跑独立 Chrome A/B 页面，并连接了 DSH Web 探针页面，确认组件挂载和认证读取。回归脚本使用现有 Playwright，可单独复跑。 独立上下文复跑双端用例通过，包含卸载后停止交付数据的断言，Session ID 为 Unknown。临时包带有 DSH 需要的客户端声明，WorkNerve 现有 ESM 入口继续供常规消费者使用。

## 接手查证

记录日期 2026-12-11，Asia/Shanghai。初始任务基准 `13956f942f7db2dae702920339577e55634f415e`。在 #54 合入后，最终验证从 `904209d58216bed1394c59bf2f561942952a1f8f` 新建干净 Windows 工作树，逐文件复制未提交候选。#51 已合入现行覆盖要求，#55 的开放修订只作追溯参考。 [#51](https://github.com/LordVenatagon/dsh-worknerve/pull/51) · [#55](https://github.com/LordVenatagon/dsh-worknerve/pull/55)

| 检查项 | 结果与证据 |
| --- | --- |
| 工程基线和依赖边界 | **Pass**。单一 catalog/lock、Nx 和 Syncpack。四包无缓存构建、23 个源码模块、42 条依赖边和七个公开构建入口。后端沿用 esbuild 的 ESM、静态入口和 metafile 门禁；浏览器由 Vite/Rolldown 构建。违规 SQLite 导入、浏览器导入可信 codec、移除或更改 canonical 资产均被拒绝。 [架构回归](../../tests/architecture/structure.test.mjs) |
| rc.2 数据输入 | **Pass**。`decodeBackendSnapshot` 复用 #54 的 schema 和 Ajv 8.18.0、ajv-formats 3.0.1。实际校验合法输入、非法字段和版本、越界 revision 与错误的命名空间、工作区或访问周期。失败返回 `invalid-data` 或 `forbidden`。原 schema SHA-256 为 `711dc82b546c6670696f68164b25fd9487cb3cef07bf2bcdac9769a428c93ea2`。 [协议验收用例](../../tests/foundation/canonical.test.ts) |
| 运行资源与存储 | **Pass**。`createManagedBackendRuntime` 用 Effect 4.2.0 Scope/Layer 管理运行代，验证并发启动、取消、启动失败恢复、关停和旧句柄失效。Node 26.15.0 实际使用 SQLite 3.54.1，验证 WAL、约束失败回滚、未提交进程退出后重开，以及资源关闭。SQLite source ID 为 `2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76`。 [运行时和存储测试](../../tests/foundation/runtime.test.ts) |
| 浏览器和 DSH | **Pass，限独立浏览器和 DSH Web 宿主**。React 19.3.1、Vite 8.2.4、Playwright 1.65.2、Chrome 158.0.8127.38。浏览器还验证了加载状态、切换身份清空旧结果，以及无权限与记录不存在都返回不可用。DSH 0.2.2-rc.5 在一次性测试 profile 中真实装配客户端与后端，宿主运行在 Node 24.21.0 / Cordis 4.1.0。 [浏览器用例](../../tests/browser/foundation.spec.ts) · [后端探针](../../tests/host/dsh-foundation.mjs) · [双端探针](../../tests/host/dsh-client-foundation.mjs) |
| Electron 桌面 | **Not Run，批准后置**。本轮宿主验收采用 DSH Web。完整 read unit、九集合 Delta、原子写入、完整 Atlas、生产执行器和真实企业接入沿原阶段门禁。 [#50 验收条件](https://github.com/LordVenatagon/dsh-worknerve/issues/50) |

### 复验命令

最终环境为 Windows PowerShell、Node 26.15.0、pnpm 12.27.0。以下命令的实际退出码均为 0。

| 命令 | 实际结果 |
| --- | --- |
| `pnpm install --frozen-lockfile --ignore-scripts` | 锁定安装及供应链策略通过 |
| `pnpm check:deps`、`pnpm peers check` | catalog 与 peer 检查通过 |
| `pnpm typecheck`、`pnpm typecheck:browser` | 两套类型检查通过 |
| `pnpm build --skip-nx-cache` | 4/4，运行时设置 `NX_DAEMON=false`、`NX_NO_CLOUD=true` |
| `pnpm test` | 23 项架构、15 项集成、16 项基础全部通过 |
| `pnpm build:browser`、`pnpm test:browser` | 浏览器构建通过，真实 Chrome 1/1 |
| `node tests/harness/main.mjs` | A 返回 R-101，B 返回 R-102 |
| `pnpm test:host` | `WORKNERVE_DSH_DESKTOP_ROOT` 指向获准本机安装后，探针返回 ACTIVE、RELEASED、UNLOADED |
| `pnpm test:host:client` | DSH Web 双端装配、宿主认证读、拒绝匿名请求、Loader 卸载和资源释放通过 |
| `node --test scripts/tests/engineering-snapshot.test.mjs` | 11/11 |
| `pnpm audit --json`、`pnpm -r licenses list --json` | 审计各严重级别 0，158 个许可条目均有 SPDX 分类 |
| `git diff --check` | 通过 |

测试结束后 4177 端口无监听，DSH 隔离配置目录无残留。初版和中间验证工作树的清理命令被宿主策略拦截，两处仍保留。

## 2026-12-12 · 主线合成接手复跑

验证者为未参与 M1 实现的 Sol 会话，独立推导预期并执行本地复跑。本节记录接手证据，正式验收与签发另行处理。使用 `git clone --local --no-hardlinks --no-checkout` 创建隔离检出并 detached 到主线 `1630f193e9b77d0bbac872bb9c5297efa9617196`。Windows x64（10.0.26300.0）、PowerShell、Node 26.15.0、pnpm 12.27.0、SQLite 3.54.1、Playwright 1.65.2、Chrome 158.0.8127.38。结束时隔离检出的工作树干净。

从 J04 §6.6.2 的独立预期验证，新消费者通过包的 Node codec、backend 和 client 入口接入。可信调用方为 envelope 提供 namespace、workspace 和 epoch，为 ViewClient 绑定合成主体。A 仅见 R-101，B 仅见 R-102。越权和目标不存在的查询结果一致，候选请求附带的主体不影响身份绑定，UI 退订后仍可读取。反例覆盖旧 epoch、错 workspace、非法 relation、非法 JSON、未证覆盖、未知能力、队列取消、启动失败回收、并发关闭和重启后旧句柄失效。首次手写 envelope 缺少四个必需集合。冻结 schema 正确拒绝，更正探针输入后通过。 [J04/J05](../architecture/software/ENGINEERING.md) · [消费者探针](../../verification/handover/m1-consumer.test.mjs)

在仓库根目录执行。设置 `NX_DAEMON=false`、`NX_NO_CLOUD=true` 后进行构建。表中的 `pnpm` 命令在 PowerShell 使用 `pnpm.cmd`。

| 命令 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile` | **PASS**，退出码 0，锁文件未变 |
| `pnpm check:deps`、`pnpm typecheck`、`pnpm build --skip-nx-cache` | **PASS**，均退出码 0，四包无缓存构建 |
| `pnpm test` | **PASS**，退出码 0，23 项架构、15 项集成、16 项基础 |
| `pnpm typecheck:browser`、`pnpm build:browser`、`pnpm test:browser` | **PASS**，均退出码 0，Chrome 1/1 |
| `node tests/harness/main.mjs` | **PASS**，退出码 0，合成 A/B 展示通过 |
| `node --test verification/handover/m1-consumer.test.mjs` | **PASS**，退出码 0，独立探针 3/3 |
| `node --test verification/handover/m1-unsafe-revision.test.mjs` | **PASS**，退出码 0，backend wire 断言通过。结构 codec 的处理结果仅作诊断 |

两份探针以独立命令执行，在锁定检出的 `.git/` 内用归档的相同文件实跑。最初的探索探针退出码为 1。backend wire 断言通过，结构 codec 同样拒绝超限的试验假设失败。最终归档探针仅断言 backend wire 拒绝，结构 codec 的诊断允许未来收紧。探针使用两个不同的 wire revision `9007199254740992` 和 `9007199254740993`，后者在 `JSON.parse` 后舍入到前者。接受已解析对象的 `@worknerve/contracts/protocol` 按冻结 schema 校验整数和可信 scope，两次均返回成功。接收原始 JSON 的 `decodeBackendSnapshot` 经 composition 显式检查 `Number.isSafeInteger`，两次均返回 `invalid-data`。 [超限反例](../../verification/handover/m1-unsafe-revision.test.mjs) · [结构 codec](../../packages/contracts/src/protocol.ts) · [backend 入口](../../packages/dsh-plugin/src/backend/index.ts) · [wire 校验实现](../../packages/worknerve/src/composition/index.ts)

J04 §6.6.2 和 #50 要求复用唯一 rc.2 schema、Ajv codec、适用 Result/Failure 及真实正反例。#54 明确把 Node `contracts/protocol` 的交付承诺限定为结构验证和可信 scope 对照。DD01 的 revision 安全整数与超限负例约束在对外基线及原子提交/兼容设计中适用。实际交付的 backend wire 路径拒绝超限。本反例暴露把结构 codec 成功当成完整 wire 接纳的接手风险。当前证据无法认定任意未来消费者均已实现 revision 门禁，也未找到 #50 或 #54 要求结构 codec 与 wire 入口对超限输入提供相同保证的验收条款。对这次合成接手，已验证的 wire 路径通过，结构层假设失败作为边界证据保留，不据此判定 M1 交付阻塞。 [J04/J05](../architecture/software/ENGINEERING.md) · [DD01](../architecture/software/KERNELS.md) · [#50](https://github.com/LordVenatagon/dsh-worknerve/issues/50) · [#54](https://github.com/LordVenatagon/dsh-worknerve/pull/54)

锁定提交 `1630f193e9b77d0bbac872bb9c5297efa9617196` 检出时，中英文根 README 的安装示例仍使用 `--no-frozen-lockfile --ignore-scripts` 并省略构建，文档导航仍描述 lock 未生成，DSH 包 README 仍描述仅有结构探针的阶段。此次采用了锁定提交中的 Windows CI 入口。 [该提交的中文 README](https://github.com/LordVenatagon/dsh-worknerve/blob/1630f193e9b77d0bbac872bb9c5297efa9617196/README.md) · [该提交的文档导航](https://github.com/LordVenatagon/dsh-worknerve/blob/1630f193e9b77d0bbac872bb9c5297efa9617196/docs/README.md) · [Windows CI](../../.github/workflows/foundation.yml)

**NOT RUN** 本次仅复跑合成接手，真实 DSH Web 和 Electron 未复跑。独立许可清单、依赖审计和历史 SIM03/04 固定检出也未复跑。企业、完整 Atlas、M2 及 #10 封存验收不属于本次范围。

### 阶段决定所需的剩余证据

按 J04 B.0/B.1 与 #50 对账，以下证据绑定主线 `1630f193e9b77d0bbac872bb9c5297efa9617196` 或标明历史来源。合成接手通过可用于独立覆盖核对。阶段退出仍要求逐项判定原证据、新证据和经维护者批准的后置，并证明遗漏当期必需项会阻止退出。 [J04/J05](../architecture/software/ENGINEERING.md) · [§12](../architecture/software/STRUCTURE.md#12-综合技术栈收敛sw-02030405-的共同输入proposed2026-12-08) · [#50](https://github.com/LordVenatagon/dsh-worknerve/issues/50)

| 领域 | 阶段决定需要核对的证据 |
| --- | --- |
| 工具链、供应链与构建替代 | 锁定 Windows 安装、单一 catalog/lock、类型检查和无缓存构建已复跑。许可、peer 与供应链审计沿用上文历史记录。esbuild ESM、metafile 和 Vite/Rolldown 的实际效果已有证据。阶段记录仍需明确接受 esbuild 替代的理由与真实 loader/exports 兼容边界。 [#37 骨架证据](WN-M01-FOUNDATION.md) · [#56](https://github.com/LordVenatagon/dsh-worknerve/pull/56) |
| 包、owner 与架构门禁 | 四包、六域四内核、实际依赖图和 23 项架构用例已复跑，包含浏览器触及 Node codec 和越界导入。B.1 的交接记录仍需汇总模块 owner、入口、依赖、尚未实现和下一步归属，包声明可用作线索。 [架构回归](../../tests/architecture/structure.test.mjs) · [包入口](../../packages/) |
| 受信身份与 ViewClient | 合成主体 A/B、最小投影、拒绝与不存在不可区分、取消、退订和重启后旧句柄拒绝已复跑。原 DSH Web 探针验证认证连接映射到合成 A。阶段记录仍需标明现有 scope 校验 owner 和实际入口。完整 proof/fence/guard 检查、事务内授权与撤权交付由暂停的 #49 及原 DD02/H2 门禁承接。 [消费者探针](../../verification/handover/m1-consumer.test.mjs) · [#49](https://github.com/LordVenatagon/dsh-worknerve/issues/49) |
| Canonical 协议 | 冻结 rc.2 hash 与 Ajv 结构/scope 正反例已复跑，backend wire 的错误映射和超限拒绝通过。完整 read unit、九集合 Delta 和 DP01 兼容矩阵按原后续门禁。 [#54](https://github.com/LordVenatagon/dsh-worknerve/pull/54) · [基础协议测试](../../tests/foundation/canonical.test.ts) |
| Effect 资源与故障恢复 | 已运行实际 Scope/Layer、资源取得失败后回收和重试、取消、并发关停与代际失效。运行层采用证据可用，高级 tracing 按需评估。 [运行测试](../../tests/foundation/runtime.test.ts) |
| SQLite 与窄 repository | **当期缺口。** B.0 将窄 repository 列入当期交付，#50 静态复查明确要求补证。现有生产入口只提供 SQLite WAL/version/source ID 和 `close`，没有窄 typed repository 的持久操作。rollback 和异常退出后的重开由测试直接调用 `node:sqlite`，已证明驱动行为，仍缺通过该 repository 边界的最小持久操作及失败回滚实证，或维护者明确批准后置。完整事实、receipt 和 journal 留在 M2，Effect SQL 仅在收益实证后采用。 [#50 静态复查](https://github.com/LordVenatagon/dsh-worknerve/issues/50#issuecomment-7611955586) · [SQLite owner](../../packages/worknerve/src/infrastructure/sqlite-foundation.ts) · [运行测试](../../tests/foundation/runtime.test.ts) |
| 前端、测试与诊断 | React/Vite 的 Chrome 合成用例、Node Test/Vitest 与基础关闭和错误结果已复跑。完整 Atlas、虚拟化、主 renderer 和高级诊断由 H5/DD09 等原门禁承接。 [浏览器用例](../../tests/browser/foundation.spec.ts) |
| DSH 宿主 | #56 和上文保留真实 DSH Web 装载、宿主 React、认证与卸载实证。该次独立 Web 复跑 Session ID 为 Unknown，本次合成复跑没有补做宿主实证。Electron 经维护者批准后置，对当前 Web 范围无阻塞。生产 IPC、真实主体绑定和撤权交付仍按原 H1/H2 验证。 [#56](https://github.com/LordVenatagon/dsh-worknerve/pull/56) |
| 历史证据、封存边界和后置项 | #37 原六项及 SIM03/04 固定检出证据可追溯，本次未重跑历史检出。B.1 仍需在交付记录核对适用旧回归、公开共享根冲突和 #10 不受影响证据。#10 exact ABI/H4、SDK/executor 和真实平台保持原授权门禁。TanStack DB、XState、React Aria/Radix、OTel 等按原责任和触发条件评估，属于非当期强制项。 [#37 骨架证据](WN-M01-FOUNDATION.md) · [SIM03/04 历史入口](../../verification/legacy/sim03-04/README.md) |
| 独立验收与责任登记 | #50 仍 OPEN，查询时未登记 assignee。Sol 合成接手提供非实施方证据。正式阶段决定仍缺逐项验收签发、指定共享 integrator、当前未满足项的结论和必需项遗漏会阻断退出的反证记录。#56 合并、历史 Web 实跑与本节复验各有对应证据，M2 恢复仍需维护者明确指令。 [#50](https://github.com/LordVenatagon/dsh-worknerve/issues/50) · [#56](https://github.com/LordVenatagon/dsh-worknerve/pull/56) |
