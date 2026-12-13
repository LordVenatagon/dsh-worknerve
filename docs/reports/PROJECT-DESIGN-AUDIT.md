# 现有项目从设计到交付的独立对账

本文记录修复前的主线实测和初始反例。后续修复、独立拒收与再次复验见 [#50 候选交接](WN-M01-FOUNDATION-COVERAGE.md)。

2026-12-13 · [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2) 产品范围 · [#50](https://github.com/LordVenatagon/dsh-worknerve/issues/50) 骨架接手 · [#52](https://github.com/LordVenatagon/dsh-worknerve/issues/52) 治理验证

**M1 尚未达到阶段退出条件。** 已经能通过真实入口读取合成需求并卸载。反向复核找到两个关闭失败场景、一个输入精度错误、一个缺失的仓储交接和一组尚未证明的连接约束。当前没有完整的 R-101 改期链路。[#49](https://github.com/LordVenatagon/dsh-worknerve/issues/49) 仍暂停。下列划分是原事项内的验证结果和建议分工，不新建 Issue、不变更授权或验收状态。

- [固定设计与交付](https://github.com/LordVenatagon/dsh-worknerve/tree/1630f193e9b77d0bbac872bb9c5297efa9617196) 为远端 main `1630f193e9b77d0bbac872bb9c5297efa9617196`。在独立 Windows 检出重建，使用 Node 26.15.0 与 pnpm 12.27.0。规则起点为本地 `509cafe864b801a8cd3e47c56f3e91fc2c8b18e2`，其新增说明与接手测试不计入 main 产品成果。
- 三个互相独立的 GPT-6.2 Sol 会话分别读设计、源码与可运行入口、远端工作项。设计侧先列义务，源码侧不读交付总结。第四个独立会话再质疑边界和任务划分。主审用主线制品复现，逐条对照 [J06 批准范围](../architecture/software/README.md#j06)、[J04/J05](../architecture/software/ENGINEERING.md)、[J03](../architecture/software/STRUCTURE.md) 和领域契约。审查意见仅作取证线索。
- 现有四个开放事项为 #2、#49、#50、#52。#2 原生子项仅列 #4、#37，#49/#50 的关系见正文。Project 的普通 Status 仍为 Todo，包括已有 [#37 旧范围验收](https://github.com/LordVenatagon/dsh-worknerve/issues/37#issuecomment-7606282779) 的行。用原批准和实际交付判断，按父子树或 Todo 直接派工都会出错。

## 当前能用到哪一步

| 入口和原要求 | 主线实测 | 判断 |
| --- | --- | --- |
| J04 B.1 双主体读取，经 [后端](../../packages/dsh-plugin/src/backend/index.ts)、[Context](../../packages/worknerve/src/domains/context/index.ts) 到[客户端](../../packages/presentation/src/index.ts) | A 只见 R-101，B 只见 R-102。定向不可见与不存在均 unavailable。未知覆盖保留，重启拒绝旧句柄。浏览器切换、取消和退订通过 | PASS，合成读取可复用 |
| H1/H2 本轮有界宿主装配 | 本机 DeepSeek Harness 0.2.2-rc.5，隔离临时 profile。Loader 报 Node 24.21.0 / Cordis 4.1.0，实测注册、释放、卸载。Chrome 进入真实 Web，未认证 401，登录显示 R-101，外传 subject 参数 400，卸载后路由和挂载点撤除 | PASS，限 [Web 夹具](../../tests/host/fixtures/dsh-foundation-host.mjs) 和 Loader。获准 peer 固定读 A，未证明真实多主体绑定。Electron 沿 [#56](https://github.com/LordVenatagon/dsh-worknerve/pull/56) 后置 |
| J04 B.0 与 DD01 的受限仓储 | [实际 SQLite owner](../../packages/worknerve/src/infrastructure/sqlite-foundation.ts) 返回 info/close。[回滚测试](../../tests/foundation/runtime.test.ts) 第 88–109 行先关闭它，再另开原生连接执行 SQL。项目查询读取注入的 source | 驱动 WAL、回滚、进程退出恢复 PASS。项目仓储入口缺失，经该入口的验证 NOT RUN |
| 关闭完成与代际隔离 | [同步释放](../../packages/worknerve/src/runtime/index.ts) 内再次关闭先报 closed，外层释放抛错后返回 unavailable。异步释放被屏障拦住时，[托管入口](../../packages/worknerve/src/composition/index.ts) 已报 closed，重启成功，同时持有两代合成资源 | FAIL 两例。同步释放契约本身可复现；异步例证明当前接口会接收未完成的清理。观察者 onClose 不是资源释放者 |
| [DD01 修订号](../architecture/software/KERNELS.md) 与 [后端原文解码](../../packages/worknerve/src/composition/index.ts) | 2、2.0、4.2e1 和最大安全整数成功，2.5 与超限整数拒绝。但 2.00000000000000001 被 JSON.parse 舍入为 2 后接收 | FAIL。原文入口仍有机会识别精度损失。已解析对象无法还原原文，结构校验和公开入口须分清 |
| [DD09 §7.2.1](../architecture/software/WORKBENCH.md) 的合成接入 | 两种后端分别在首次等待前排入 10,000 次读取，当时 source 读取为零，随后各返回 10,000 个 ok、各读取 10,000 次。代码检查只见 runtime generation、取消和单次授权，未定位连接代次、目的地与有界准入的完整证明 | 未证。一次有限突发不能证明无限队列，10,000 也不是拟定限额。需要真实超限、重连和恢复用例 |
| J04 M2 首条业务链 | [固定 source](../../tests/fixtures/requirements.mjs) 提供 12-18，业务 Adapter、Data、Transaction、Reactive、Perception 尚返回 unavailable。[ViewClient](../../packages/contracts/src/view.ts) 提供查询及关闭通知 | 尚未交付改期写入与消费。明确拒绝符合现阶段骨架要求。没有在暂停状态下实施 M2 |

## 任务怎样划分

### #50 先补四项，再做一次组合交接

| 负责边界 | 实施范围与独立完成判据 | 可并行与依赖 |
| --- | --- | --- |
| 运行时资源所有者 | 明确接受的清理契约。获取或释放中重入不能提前报 closed。清理失败不得重启。异步清理要么真正等待，要么在接口和运行时明确阻止误用。保留重复关闭、反序释放、旧句柄失效及获准重启 | 优先处理。只改生命周期及相应用例，供仓储和连接复用 |
| 协议与后端入口 | 在丢失精度前核验原始 revision，保留合法整数写法、原 schema hash 与授权范围检查。实跑上述正反例和超限边界。结构 codec 另说明已解析对象能保证什么 | 可独立验证。沿用唯一 codec，不提前做生产 Delta |
| 基础仓储 | 经项目所有的窄接口完成最小合成写入和读回。失败回滚不留半写，重开只见已提交值，释放后拒绝使用。由同一资源所有者管连接 | 可先验证局部，接入时复用运行时修订。业务事实、回执与 journal 留 #49 |
| 合成连接与视图 | 可信夹具绑定 caller、目的地和连接代次。旧连接迟到即使版本更高也不得覆盖新连接。按实际设定填满队列，检查超额处置、取消和卸载归还容量、合法请求仍通过 | 复用当前 A/B 与真实 Web 夹具。无须提前启用生产 IPC、真实 Agent 或敏感交付 |
| 整合人与非实施验证者 | 在同一候选重跑以上反例和获准入口，核对旧 #37、[#54](https://github.com/LordVenatagon/dsh-worknerve/pull/54)、#56 的证据适用性、构建替代理由、根文件冲突与后置。修正 [core 说明](../../packages/worknerve/README.md) 中仍称没有 SQLite/Effect 的历史信息。删除任一当期必需证明均不得申请退出 | 前四项合流后复验。共享 composition、导出及根配置由整合人统一处理。原阶段决定仍由维护者作出 |

四个工作结果可以分别审查。它们共用的 composition 与最终验收只安排一次。并行指依赖可分离，实际认领和写入仍按既有授权及互斥条件。未指派具体人员，未重开 #37。

### #49 保留一个纵向目标，六项工作共用一组独立预期

[J04 主线原文](https://github.com/LordVenatagon/dsh-worknerve/blob/1630f193e9b77d0bbac872bb9c5297efa9617196/docs/architecture/software/ENGINEERING.md#L205) 与 [DD09 原文](https://github.com/LordVenatagon/dsh-worknerve/blob/1630f193e9b77d0bbac872bb9c5297efa9617196/docs/architecture/software/WORKBENCH.md#L783) 必须一起读。只列 XCON-01–09 会遗漏 500 条合成需求、D1 与用户独立读取、精确已读的最小验证。真实 Agent、企业和完整 P2 另行实证。

| 工作与主责 | 交给下一方的结果 | 足以拒收的用例 |
| --- | --- | --- |
| 受控采集，Adapter | 本机 HTTP 分页形成可验证的完整读单元，附来源、覆盖和版本依据 | 第二页失败仍推进水位，断开来源被标为已完整，或影响独立来源。01、09 |
| 可信提交，Data/Transaction 与 Authorization | 先查当前授权，再查相同键及摘要的旧回执，仅新写核对进度。原子写入事实、证据、事件、覆盖、进度、回执和日志 | 丢响应后旧水位合法重试被拒、异摘要通过、撤权后返回旧回执、进程退出留半写。01、02、06、07 |
| 变更与重算，Reactive | 依持久日志、事实及关系依赖，交付当前计算依据和待处理代次 | 18→20→22 被旧结果覆盖，18→20→18 少一次发生，原空查询新增关系不重算，丢唤醒后无法恢复。03、04、05、07 |
| 授权读取，Context | 同一合法视图中交付相容的事实、质量与派生状态 | 隐藏变化泄露计数或版本，未知与空集混淆，当前日期拼旧风险，撤权后旧结果仍可消费。05、06、08、09 |
| 最小业务消费，Perception、Atlas 与 D1 合成入口 | 在 500 条合成需求中复现改期与恢复，A 和 D1 独立获权读取，B 不见隐藏项。明确查看仅确认所见事件 | E1 的迟到确认吞掉 E2 或清掉逾期，界面回执冒充 Agent 接受，旧回执清除新待办。08、10 适用部分 |
| 组合验证，整合人与独立验证者 | 从首个合法读单元即开始串联。本机 HTTP、临时 SQLite、真实模块及合成消费者共用固定时钟、输入、屏障和独立全量预期 | 原计划被覆盖、失败重试多记事件、重启补造实时通知、所有请求一律拒绝、仅证明最终日期或新旧实现相等，均不得通过 |

恢复前重查 #50 验收、候选及授权。不得根据本报告启动或合并。

### #2 下的 M3、M4 只划结果与依赖

这两阶段在本次查询中均无里程碑任务。复用已停止事项的验收依据，不重新激活旧 Issue。以下均为后续分工，尚未逐功能执行。

| 归属 | 独立结果与主要反例 |
| --- | --- |
| M3 领域合流 | 在真实领域实现上复验 **XCON-01–30** 的适用路径。01–09 的旧证据只覆盖原输入、制品与环境。对接 [T02](../adapter/T02-ACCEPTANCE-MATRIX.md) 的采集、身份与映射。同一来源真实改期与规则纠偏必须分开，历史 SIM 只作对照 |
| M3 制品与纠偏 | 11–20 由 Integration、Adapter、Evolution 分别承接精确制品激活、隔离纠偏和验证解禁。安装成功后仍可能未修复，旧批准不得解开新隔离，多实例只确认已验证者。真实执行须满足 H4 和原独立 ABI 条件 |
| M3 命令、视图与撤权 | 21–24 由命令所有者处理身份、确认、幂等与未知外部结果。25–29 由 Context 和授权所有者处理授权子图、分页、注册竞态、重取及交付前撤权。隐藏条件不得影响计数，丢失连续性后不得伪造实时变化 |
| M3 个人观察和宿主 | 10、30 由 Perception 与呈现层验证精确已读、重启恢复及跨层一致性，Binding 单独验证真实会话归因和目的地。UI、Agent、校验与业务回执不能互代。Atlas 先用同一 fixture 验证等价行为，真实宿主另证。DD04/06/08 回读 BC-A05、PE-A06、IE-A02、SKL-001 等无 XCON 直接代替的条件 |
| M4 平台与实际环境 | 每种获准真实平台各交一次独立证据，至少三种不同业务特征，再合成一条跨需求、开发和构建部署的业务路径。真实 GitHub 依授权重核，另两种选型沿原路线。CI 成功不得覆盖未完成的业务事实。汇总 [EP-01–08](../PRODUCT-ROADMAP.md)、H1–H5、原独立验证及实际设备证据 |
| 正式验收 | [FR-01–13 / P2](../FIRST-RELEASE-GATES.md) 的 37 项体验用例保留逐项映射和正反例，含真实现代宿主、物理触控板、正常及减少动效。FR12 真实企业另授权。平台演示、阶段退出、产品验收和发布分别决定 |

### #52 治理验证结果

1. **删项能制造“全绿”。** 以 main 的 [工程快照](../../scripts/engineering-snapshot.mjs) 读取 GitHub 的原始任务、合流、审查和 CI 证据。在同一组读回结果上，实际登记 #37 已验收、#50 未验收，M01 为 1/2、50%、ready=false。仅在内存副本删去 #50，变成 1/1、100%、ready=true。两者 dataHealth 都是 current，operationalStatus 都是 not_operational。它能计算登记范围，单靠这个字段拦不住遗漏。没有篡改 GitHub 或证明线上已越权合流。
2. **设计检索也会漏。** 从 T02 §2 独立枚举 106 个案例，起始规则工具只定位 100 个。MAP-15–20 的详细判据在 §3。此次修正检索入口并加反例，单独保留索引行不能满足测试。复验找到 106 个详细来源。J03 的 30 组场景与接口、FR 13、EP 8、P2 37 项均能定位。这些数字只说明可检索，不代表代码覆盖、业务通过率或完整设计分母。DD09 队列、D1 和 500 项要求仍靠回读正文发现。
3. **仅按原任务摘要会少派工作。** 从 #49 的总引用可知应覆盖事务、授权、恢复，但需要补充逐项判错用例及接口交接。首次拟划 M3 时只列了后 21 个 XCON，独立复审回到 J05 第 328 行，将前九项的领域复验补回，沿用旧证据，不重新开发。仓储的驱动测试也不能代替真实仓储。相反，将真实 Electron、完整业务库、生产 IPC 强加给 #50 会误派工作。
4. **原事项的修订方向。** [#55](https://github.com/LordVenatagon/dsh-worknerve/pull/55) 对照阶段范围和未编号行为；[#53](https://github.com/LordVenatagon/dsh-worknerve/pull/53) 核对独立设计清单与实际交付、删除/错接用例及部分证据；[#44](https://github.com/LordVenatagon/dsh-worknerve/pull/44) 实证独立签发、停止和合流约束。三者仍为候选。[#57](https://github.com/LordVenatagon/dsh-worknerve/pull/57) 仅供联合验证，不合流。[#52 原独立回执](https://github.com/LordVenatagon/dsh-worknerve/issues/52#issuecomment-7614644160) 仍为 FAIL / Not Operational。此次没有启用无人值守、修改远端、触发生产写入或签发阶段验收。

## 复现与回归

| 环境及命令 | 实际结果 |
| --- | --- |
| main 已隔离检出，`pnpm install --frozen-lockfile --offline`、`pnpm check:deps`、`pnpm typecheck`、`pnpm build --skip-nx-cache` | PASS。已有本机 store，四包无缓存重建。此轮没有从空 store 联网重装 |
| `pnpm test`、`pnpm typecheck:browser`、`pnpm test:browser`、`pnpm dev:harness` | 架构 23、集成 15、基础 16、浏览器 1 通过，CLI A/B 展示正确。随后热构建 4/4 命中 |
| `pnpm exec nx show projects --affected --files=<路径>` | 分别传入 pnpm-lock.yaml、pnpm-workspace.yaml、tsconfig.json、reference/S1-RC02-05/schemas/protocol.json，均返回四包。实际逐文件改写及全套缓存失效矩阵未重跑 |
| 进程级 `WORKNERVE_DSH_DESKTOP_ROOT` 指向获准安装，`pnpm test:host`、`pnpm test:host:client` | 两项 PASS，仅隔离测试 profile、合成输入和本机回环 |
| [原 SIM 历史检出](../../verification/legacy/sim03-04/README.md) `e8a00f1a1974cf487de151bd20bf9b2c45d79023` | `node node_modules/typescript/bin/tsc --noEmit`、`node --test tests/sim03/*.test.ts tests/sim04/*.test.ts` 33 项通过。Node 26.15.0，未复刻历史 Node 24。按 [SIM04 报告](WB-TASK-004.md) 导出两组快照交原 Python validate_snapshot 逐份验证，12/12 与 9/9 均通过 |
| main 的 reference/S1-RC02-05、S2-SIM02 分别执行 `python -X utf8 -B -m unittest discover -s tests` | 系统 Python 原缺 jsonschema。隔离目录仅装 jsonschema 4.26.0 及默认依赖时，S1 test_naive_instant 失败，未拒绝无时区输入。补 rfc3339-validator 0.1.4 和 six 1.17.0 后 55/55、40/40 PASS。保留依赖和拒绝用例，原预期未改 |
| reference/P2.1 的 `node --test tests/*.test.mjs` 及 Atlas SHA256SUMS | 526/526 参考测试通过。10 个 Git blob 哈希一致，Windows 检出三份文本仅有 CRLF 差异。没有以参考工程替代正式 P2 |
| 规则工作树 `pnpm project:review`、`pnpm test:governance`、`pnpm test:handover` | observed，4 个开放 Issue、4 个开放 PR，有共享文件。初始治理测试 29 项，修订后 31 项通过，原接手 4 项通过。远端 CI 未执行本地修订 |

**复跑反例。** 在规则检出中取得下列脚本的绝对路径，在已构建的上述 main 固定检出根目录执行。第一条通过该目录的包导出读取实际制品。第二条只读 GitHub，需要已有 gh 读取能力，若历史回执不可用则中止比较。

```powershell
node --test "$rulesRoot\verification\handover\design-audit.mjs"
node "$rulesRoot\verification\handover\registered-scope-audit.mjs"
```

[产品反例](../../verification/handover/design-audit.mjs) 的实际退出码为 1，四项中一项通过、三项失败，突发查询为额外观察。[登记删项对照](../../verification/handover/registered-scope-audit.mjs) 成功复现上述两种计算结果。两条均需显式运行，尚未作为线上必过检查。下一轮在修订候选上复跑第一条，失败项必须转绿且保留合法输入，再补仓储和连接的真实交接证据。
