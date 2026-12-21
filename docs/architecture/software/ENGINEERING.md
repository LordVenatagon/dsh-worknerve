# WorkNerve — 工程迁移、并行建设与验收（DD-11–12 / J04–05）

[统一软件设计 / J06](README.md#j06) · [项目导航](../../README.md) · [完整讨论与原始图表](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/ENGINEERING.md)

**现行阅读版 · 2026-12-10。** [J06 §5](README.md#j06) 的 F1–F5 已整体批准；下文原审计日期、Proposed/候选标题及图源保留以兼容原引用和追溯。它们不再表示 F1–F5 待批准，也不将原明确待实证、待详细设计或未来范围升格为已实现/已授权。具体决策边界与退出以 [J06](README.md#j06) 为准。

 本卷负责 M0–M4、共享工作轨与独立验收，不再围绕 SIM 编号组织正式代码。M1 启动前已有 packages/worknerve、contracts、presentation、dsh-plugin，六域四内核与有限结构 smoke；历史验证位于 verification/legacy，旧工具链仅从固定历史 checkout 复现。M1 必须实际锁定依赖、构建、装配、合成业务与真实依赖门禁；#10 独立分支不受本结构影响。J04/J05 的工程与验收原则已通过 F4/F5 批准，管实际实施契约与验收，不从本文授予工程权限。

**接手时先核对验收范围。** [M1 技术基础](https://github.com/LordVenatagon/dsh-worknerve/issues/50#issuecomment-7692754908)于 2026-12-14 在 `687653a` 通过阶段验收。[M2 首条合成链](https://github.com/LordVenatagon/dsh-worknerve/issues/49#issuecomment-7719768586)于 2026-12-15 在 `30fe7bd` 通过阶段验收，覆盖单写入者 R-101 及适用 SIM03 同输入差分。引入多写入者前仍要独立验证 CAS 冲突与回滚。下文早期建包、候选任务和并行方案保留设计依据。当前工作按 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2) 的用户结果和 [GOV-001 交付顺序](../../DEVELOPMENT-GOVERNANCE.md#function-first) 接续，不能依据旧任务正文重开骨架，也不能由 M2 推定父需求、M3/M4、真实接入或发布通过。

**直接阅读路径：** DD11 §6.6：M0–M4、J04 A–C/B.1/B.2、合流和迁移；DD12 §6.7：J05、独立预期、证据和失败判据。

**状态规则：** 本卷是相应详细设计唯一正文；现行已确认约束、审阅候选与待实证能力须区分。原领域权威、J06 的批准状态及 FR/P2/EP 优先。文档重整不构成 Theory Complete、Task Ready 或工程授权；原讨论中的基准、评审过程及历史替代方案以固定版本追溯。
## 工程建设与交付验收

原 §13.6.6–7（DD-11/12）集中于此，章节编号与原标题锚点保留。它们是工程组织、迁移与验收设计的唯一详细落点，不是任务创建或实施授权。当前用户明确暂不生成任务。J04 B.1 保留实际 M0/M1 接手和 #10/PR #21 根配置冲突保护；J05 保留统一验收、独立 Oracle 及证据要求。J01、早期交接审查与独立审计启动说明是可追溯过程记录，最终状态以 J06 为准。

<a name="dd-11"></a>

### 6.6 DD-11 工程迁移路径与建设顺序（Accepted direction: architecture skeleton first / implementation Proposed，2026-12-09）

基准 [95b0e9f](https://github.com/LordVenatagon/dsh-worknerve/commit/95b0e9fc8026e441bb4bbfd1f98694b1d5afb1d7)，承接 §6.5 三轮候选联合契约及 §6.2.1 已确认方向；用户继续推进，不等于批准 DD10/11 或自动授权任务。复读 GOV-001/002/003/§8.7 84936e2、AGENTS 3651778、TRANSITION 182eef8（正式结构不受旧模拟布局约束）、PRODUCT-ROADMAP 32c8bd1（Connected Perception 与第一大版本范围区分、EP）、FR 690c240、main tree/package/tsconfig、全部现有 Issue 和开放 PR、五个 TS 源码及 SIM03/04 test/CI。引用原权威任务和验收，不另造版本门槛或重复任务。此处规划当前优先交付切片，不提前建设任务工作台、系统 Adapter、企业写入、专业 Fork、其他宿主、多企业并行或模型决策；第一大版本后续能力仍按路线确认。

**建设顺序修订（Accepted direction，2026-12-09）**：用户明确提出“工程方面我认为可以先构建一个大的架子，毕竟模块方面已经确定，需要的是往模块中填东西”。据此选择正式目标架构骨架先行、并行填充领域实现、纵向业务验证，而不是等每个业务切片才建立已确定模块。替代 [5d6e917](https://github.com/LordVenatagon/dsh-worknerve/commit/5d6e917b96e5250d0845d750b9c1de8e88262eef) 中 M1 按使用时逐个建立已确定模块的顺序，保留基线保护、独立验证、单一权威和渐进切换。确认的是建设方法，不是正式冻结全部示意 ABI、批准新增任务、启动代码改动、安装依赖、合并或变更 #10 盲测。骨架是可编译、可装配、有实际依赖契约和最小生命周期测试的工程基础，不是空目录、假成功实现、未来未确认模块或提前建设全部产品功能；具体交付参数见 M1。与 TRANSITION 中不建空包/空模块原则一致：已确定模块具有明确当期职责、端口及可验证装配，而非占位目录；无明确职责的未来能力仍不建。

#### 6.6.1 实际工程与复用判定

| main 资产 / 实读 blob | 已有能力及复用策略 | 不能直接当作正式产品 |
| --- | --- | --- |
| src/sim03/connector.ts 75e471f | 受控 loopback HTTP、manifest/page/audit、有限 retry/timeout、SourceRow/Checkpoint/SyncFault；复用可验证的序列、分页和错误算法/fixture | 特定模拟协议/来源、整数 cursor 不是通用平台 SDK；真实 Broker/endpoint trust/ACL 未证；不把 loopback 限制直接放宽为任意 URL |
| src/sim03/adapter.ts 1754a32 | mapSource、validateFragment、snapshot、Ajv2020/format，复用实际 rc.2 schema 及闭合校验 | 模拟映射与手写 Fragment 不等通用企业可执行规则/完整所有者权限 |
| src/sim03/runtime.ts 88a54c9 | 通用 AdapterRuntime<Input,Row>、DatabaseSync、BEGIN IMMEDIATE、旧 generation CAS、authorize 回调、提交前 allowed、原子 checkpoint/projection、scoped query | 现有 sim03_checkpoint/workspace/scope/source + JSON 两块，内存 verified/status，source 粒度授权，不等 DD01 完整 fact/receipt/journal、DD02 durable fence 或跨进程真实隔离；不能仅移动文件宣称完成 |
| src/sim04/rules.ts ae1d2fc | orchid/cedar 独立数据规则、materialize、verifySourceVersion、JSON.stringify tuple key；继续用已有合法 codec 及回归向量 | 流程为公开合成 fixture，不作为真实企业语义；未证所有语言/边界 codec 等价 |
| src/sim04/runtime.ts bc5a267 | 复用 AdapterRuntime，个人 scope、并发 ticket/取消、acquisition/personal snapshot 分离 | personal filter 不是完整 PER/CTX，不能用其输出反推所有获准事实 |
| tests/sim03/04 runtime.test.ts 4c07353/1e4e046、oracle.json、模拟 HTTP/scenario、export、benchmark | 保留独立业务预期、异常/重启/撤权/异构/codec，逐切片向新入口做行为对照 | 历史通过不证明新架构已通过；不修改 expected 来迁就新实现，不访问 #10 封存 oracle |
| package.json 11037a5、tsconfig dc421e8、.github/workflows/sim03.yml 0ba3e50 | Node 24.16.0 实际 CI pin、pnpm 12.18.0、TS5.9.3/Ajv8.18/Node Test；strict NodeNext noEmit；锁定安装及 Windows tests | root name 仍 dsh-workbench，只有单包，CI push 仅 engineering/sim03-http 与 codex/sim04；未证明 main/新 PR 自动运行、DSH 兼容或生产构建；更名、workspace 和 CI 迁移需明确范围/回归 |

**历史 Phase III J04 实际状态（现行工程布局以 B.2 为准，2026-12-09，基准 `1b094b7fa39c604658f8a17bd798546f00b4b3e3`）**：main tree 仍仅 src/sim03/04 五个 TS 文件、tests/sim03/04、根 package.json/pnpm-lock.yaml/tsconfig，无 workspace/packages。根 Node ^24.16.0 / pnpm 12.18.0 / TS5.9.3 / Ajv8.18.0；现有 sim03 CI 仅两个历史分支，未覆盖正式骨架 PR。#3/#4/#9 completed；#10 in-progress，PR #21 draft head `8ed5a04f1d173034c02c8f3a303f432e0eaeee62`。公开独立 [A 轨首轮回执](https://github.com/LordVenatagon/dsh-worknerve/issues/10#issuecomment-7509335989) 为 work.read Fail / schedule.read Blocked / 0 Snapshot；[A-v2/B 交接](https://github.com/LordVenatagon/dsh-worknerve/issues/10#issuecomment-7509337539) 尚无后续独立通过证据。#11–14 Deferred（#8 当前说明优先）；#17–20/#24–26 closed/not_planned，非完成，不作为现行任务依赖或可启动任务；#16/#23 需求继续开放。#5 Proposed，真实读取另授权。#28/#29 与 PR #27 治理另轨，不阻塞无关产品工作；#27 草案不覆盖正式 GOV003。未检查未提交工作区、未接触封存 oracle、未运行测试/CI/DSH。旧规划的任务关系及原完整图保留于 [J04 前历史基准](https://github.com/LordVenatagon/dsh-worknerve/blob/1b094b7fa39c604658f8a17bd798546f00b4b3e3/docs/research/SOFTWARE-ARCHITECTURE.md)，以下 M0–4 与 §6.6.4 为本轮现行审计候选，不改 Issue。

GOV-003 比较：(A) 在 sim03/04/05 目录无限叠加：快速局部开发，但模拟机制成为生产真源、跨域/授权/DAG 债务增长；(B) 一次性推倒重写：可追目标架构，但丢失已验证行为、扩大冲突、很晚才可验证真实业务；(C) 首选完整已确定目标骨架先行、领域并行填充、纵向切片渐进替换：保留旧 oracle 与可复用算法，新业务通过可信接口和目标包实现，先用合成对照再切换单一权威。不是机械 strangler 双写/长期双运行；不因为复用省改动放宽安全。§13.6.1–2 的目标 DAG 与 owner 继续约束，代码文件/类/库选择仍由 Codex 在批准边界决定。

#### 6.6.2 迁移的可执行顺序与失败出口

```mermaid
flowchart TD
 A[Preserve accepted SIM03 / SIM04 oracle] --> M[Verify baseline and toolchain]
 M --> P[Executable confirmed-module skeleton in isolated branch]
 P --> D[Data / transaction / auth / reactive]
 P --> E[Adapter / integration / evolution]
 P --> C[Context / perception / binding]
 P --> U[Presentation / DSH backend and client]
 P --> X[Public adapter seams and approved fixture]
 B[Existing SIM05 independent FR05] --> F[Accepted exact candidate / ABI evidence]
 F --> I[Shared integration and real SDK / executor activation]
 D --> I
 E --> I
 I --> V[Authorized read-unit vertical slice / differential oracle]
 C --> V
 U --> V
 X --> V
 V --> R[Joint recovery / security / P2 / pilot evidence]
```

图为骨架及实现的工程依赖，不替代 Issue 完整验收依赖。获独立授权后骨架可在隔离 branch/worktree 与 #10 并行设计构建；不得改变 #10 已冻结输入、共享 SDK/lock/CI、候选或 oracle，不提前合并冲突修改。F 是实际 ABI 定稿及共享整合的前置，不要求其前的骨架、纯领域测试与 host probe 等待。任何跨分支合流须重新核对 #10 exact candidate/approval、实际最新 main 与用户授权；若 ABI 不相容，先修适配并重验，不修改 oracle 或降低门槛。
- M0 基线保护：核对实际授权分支和工作区，锁定 #4/#9 接受的 commit/测试/协议原件、#10 exact candidate freeze/report/approval 状态；在独立 worktree 按实际 package/lock/CI 跑既有 typecheck/test、独立参考 Python oracle 与 Atlas 原始回归，记录实测环境/失败，不以本轮静态检查替代。不要求重做已验收范围，变更触及旧行为才跑相应回归。受影响代码无法复现基线则停迁移相关部分并核实，不修 expected。工具链版本按 §12/H1–5 真实宿主及内网 npm 镜像兼容；先保留现有 Node/pnpm/TS 和 tests，再按实证批准兼容升级；确认实际 SQLite runtime（SELECT sqlite_version 等）、WAL 适用性与安全修复；不能从 Node 或包名推断。当前 CI branch filter 不覆盖新迁移 PR，拟在获准共享基线任务中补相应固定入口/独立检查、least privilege、锁定安装、无 secrets/hidden oracle、必要 Windows 环境；不修改 #10 独立验证 CI 或 #27 治理状态，不宣称新 CI 已运行。
- M1 **完整已确定模块的可执行工程骨架（Skeleton milestone，细节 Proposed）**：按 §13.6.1–2 / DD01–10 建立 contracts、adapter-sdk、adapter-executor、worknerve、presentation、dsh-plugin（backend/client 独立编译入口）、public-adapters 的明确布局。worknerve 一次建立四 kernels data/transaction/authorization/reactive、六 domains adapter/context/perception/binding/integration/evolution，以及 capabilities/runtime/infrastructure/composition 的实际边界。public-adapters 是平台项目集合；首个 GitHub 目录/包仅在有获准接口与合成 fixture/独立编译责任时建立，不自动调用 GitHub，不预建 OpenProject/Jenkins 等空包。各模块交付 owner 说明、窄 TS input/output/port、可注入依赖和至少一项该边界的编译或装配测试；已有权威接口直接引用，未实证 ABI 标候选、保留适配接缝，不把所有文档示意类型复制成不可变公共 ABI。contracts 复用唯一 rc.2 schema/codec、Ajv 与现行 Result/Failure；SDK 的真实对外 ABI 待 #10 exact evidence，executor 外部执行未隔离验证默认拒绝。定义 backend composition root、统一资源生命周期 start/stop/dispose、可信 facade 静态入口、最小诊断及 host port、client view provider/test fixture；禁止模块自己创建生产 DB、重复权限真源、通用 service locator、运行时任意 handler。所有实际配置未验证、未实现功能返回明确 unsupported / unavailable 或 blocked（依原 C08 安全映射），不返回假 empty-complete、success、批准或生成业务数据；未验证授权 deny；mock 仅 test/dev harness、与生产编译隔离，不允许 mock provider 被正式配置选择。骨架可执行性指本地合成 harness 启停、注入获准 fixture、合法静态接口调用与故障退出，非可投产/真实 DSH 兼容；实际 DSH adapter 需 H1/H2，真实 executor H4。一次性确定物理 import DAG、pnpm workspace/exports、root typecheck/test/build/architecture-check（命名候选）、backend/client TS 图与打包产物检查、禁止 SDK/浏览器导入可信内部/秘密/Node storage，负例确保检查器确实拒绝违规依赖；按 §12 已确认现代版本及轻量 Nx 工程编排方向构建，Effect/TanStack/Rust/新依赖按 H1–5 实证而非默认装齐。M1 退出验收：全 workspace 干净锁定安装/类型/构建/依赖检查；每一已确定模块存在实际端口/装配或隔离测试；故意逆向 import、伪造 scope/确认、未实现读取/执行等被拒；合成 runtime 重复启动/关闭、局部 unavailable、资源释放且无真实网络/模型/凭据；既有 SIM03/04 及 schema hash 回归，Atlas 原件与原 P2 覆盖/原 oracle 保持；交接记录 module owner/入口/依赖/完成与缺口，标为 skeleton 而非功能完成。M1 不建设全量 SQLite DDL、所有算法、真实企业连接、完整 UI、任务工作台、系统 Adapter、模型决策或尚未确认后续模块。允许工程人员在已确认契约内自行细化可逆目录/函数。由于这是跨所有轨的共享实际工程产物，建议一个独立的基础骨架任务候选归 #2（关联 #8/#16/#23 及现有任务），明确 scope、独立分支、共享修改 integrator、#10 合流门槛及退出证据；不能机械拆每个模块成新 Issue，先查重及确认授权后创建/Ready。此轮只记候选，不创建任务。
- M2 在统一骨架中并行填充、以首个合成纵向切片验证接口：选 R-101 read unit 的 HTTP→validated candidates→authorization/current fence→atomic facts/evidence/event/checkpoint/receipt/journal→authorized query，以固定 rc.2/SEM/C08 和独立预期验证正常+分页失败/旧 epoch/duplicate/lost receipt/crash，至少覆盖 XCON-01–09 适用边界。先短事务和显式依赖失效，运行机制以 §12 修订 Effect 4 首选对照（待确认）及 H3 实证为准；不同时强制 Effect/TanStack DB/worker/Rust 等。现有 SIM03/04 oracle 使用同一个独立 fixture 驱动旧/新实现，各自隔离临时 DB、固定时间/输入；可证规范化仅对内部生成 token/时间等非语义字段，独立期望覆盖 identity、authority、quality、event/occurrence、checkpoint/negative outputs，不能只旧新相同（旧也可能错）。不是双重请求真实企业或双写生产。已有 SIM04 collectionKey 与真实协议键测试继续，若需变更按 C08 ADR+授权 resnapshot。新 slice 独立通过后才改对应 consumer adapter；原源码/回归仍保留至覆盖及迁移安全获准，不提前删除历史。
- M3 **完整 Connected Perception 领域实现并行填充、按证据合流**：在 M1 统一骨架的既定职责内推进制品信任/安装/隔离、真实采集与纠偏、授权 Context、确定性感知及个人状态、Atlas 观察体验、DSH 原生身份/绑定/活动/交付、长期可靠性。#11–14 仍 Deferred，按 #8 原验收与实际 ABI/依赖重新核对是否保留任务范围，取得独立授权才启动；#17–20/#24–26 仅历史验收追溯，能力由 #16/PER 与 #23/CTX 承接，不复活旧任务。Atlas 依产品路线 2026-12-09 Accepted 替代原则，以原 P2 每项等价或更强的体验证据为准，非逐像素固定；使用合成 authorized Provider 与正式后端并行，真实宿主和 Render Lab 仍需实证。H1/H2 探针、独立纯规则/合成界面可在不涉及冻结 #10 资产时申请并行；H4 未证明隔离则禁止不可信执行，H3/H5 证明真实可靠性，敏感交付不具备 J03 共同排序证明则 blocked。V1 model evidence 仍被动记录、非前置，不预建 matcher。
- M4 联合端到端与平台接入：原 #5 GitHub 先行，OpenProject（或经确认替代 Jira）、Jenkins 为后续候选，至少三种真实公开产品的授权运行验收（GitLab 为可选第四候选），EP-01–08 全部证据聚合。真实来源不替代合成独立 oracle，真实未知企业试接入仍需单独授权；#10 完成后只能在获准环境做探索性指定平台审查，不等可持续试用。正式 FR-01–13/P2/S0–10 不减少，不将试接入等同发布。

#### 6.6.3 数据迁移和切换规则（不批准破坏性迁移）

当前代码仅见模拟 SQLite sim03_counter/sim03_checkpoint/adapter_snapshot_revision。记录含 workspace/scope/source、epoch/generation/identity/rule/cursor/at/checkpoint JSON/projection JSON；现行同一事务 upsert 和 scope counter 已受模拟测试，不具备完整持久 C08 grant/guard/receipt/journal 或新版身份映射证据。默认合成 DB 是测试资产，创建独立新数据库由原 fixture 重放获准数据，不自动导入用户本地私有数据库/真实 token/旧授权；先确认是否真的存在获准需迁移的非模拟数据。若需要保留，必须另行明确范围/批准/备份和保留策略：
1. 在独立备份/只读输入上检查 schema version、integrity、来源、真实账号/partition/instance/规则版本、稳定 identity/codec 和游标契约。只迁移可验证且当前授权的数据/lineage；未知字段/身份/旧 raw secret 不复制，无法证明等价的 cursor 和 derived cache 重新基线；不能从旧 epoch/generation 恢复有效权限，保留合法历史不制造事件。真实资料不进 GitHub/CI。
2. 可信单 writer 暂停受影响 admission/delivery，持久迁移 intent/版本与恢复引用；在隔离新 store 或 copy-on-write staging 建新 schema 与合法索引/数据；独立校验引用闭合、计数/权限、稳定 refs、fact/receipt/checkpoint、当前授权和新 owner compatibility。失败保留原 store，不开新入口。
3. 验证新文件/字节可读且持久，再经可信 active store/pointer+new generation+journal receipt 切换（具体可证明文件系统/DB 协议按 H3）；只一个生产 writer，旧写路径失效；禁止假称跨文件系统自动原子或一边复制一边继续写。已迁移的授权消费重建新基线，不重播历史动效；旧句柄失效。
4. 切换前失败可保持仍合法旧版；切换后先核实 durable pointer/receipt/当前权限，恢复已提交版本或显式 recovery-required。不能简单用旧 DB 覆盖已提交新业务数据、恢复旧权限或已知错误；真正安全 rollback 只在可证兼容、未丢新事实及当前信任授权成立，使用 fresh generation；否则保持停用/重新获准基线。破坏性清理与实际迁移另行授权。此轮无真实 DB、备份或迁移操作。


#### 6.6.4 Phase III J04 并行建设与合流契约（Proposed，2026-12-09）

基准 `1b094b7fa39c604658f8a17bd798546f00b4b3e3`；承接已确认骨架先行方向、J02 A–G 和 J03 §6.5.4（仍待重大决策明确批准）。以产品实际工程依赖替代历史按 SIM/DD 划分的工作轨；本节仅规划当前 Connected Perception。先完成共用骨架、再将实际领域能力按 owner 并行填充、以纵向切片合流；不等所有领域完工才开始集成。不存在新增正式 Issue/授权/分配，#11–14 暂缓，#17–20/#24–26 不恢复。原历史安排见 [固定基准](https://github.com/LordVenatagon/dsh-worknerve/blob/1b094b7fa39c604658f8a17bd798546f00b4b3e3/docs/research/SOFTWARE-ARCHITECTURE.md)。

**A. 一次性建设的 workspace 形状（目录/命令为候选，可逆细节由工程选择）**

```text
packages/
  contracts/             # canonical schema binding / private-versioned DTO
  adapter-sdk/           # actual ABI protected by #10; no competing public SDK
  adapter-executor/      # controlled boundary; unavailable unless trust proven
  worknerve/
    src/
      domains/
        integration/     # artifact / instance owner
        adapter/         # read-unit / checkpoint / coverage
        context/         # authorized read / query / subscribe
        perception/      # profile / evaluator / observation / delivery
        binding/         # verified association / attribution
        evolution/       # feedback / correction orchestration
      kernels/
        data/            # canonical facts / identity / evidence
        transaction/     # thin shared mechanism, not independent authority
        authorization/   # policy / scope / fence / guard coordination
        reactive/        # bounded change / dirty / due coordination
      capabilities/      # fixed typed public application facade
      runtime/           # minimal lifecycle / cancellation / scheduling
      infrastructure/    # trusted concrete store / ports
      composition/       # sole business composition root
  presentation/          # Atlas + authorized view provider
  dsh-plugin/            # separate backend/client entries, native supervisor
  public-adapters/       # actual platform projects only after authorization
tests/
  sim03/ sim04/          # preserved existing independent regressions
  architecture/         # actual resolved dependency/bundle positive+negative
  integration/          # synthetic vertical / failure / recovery
  fixtures/             # public synthetic only; no #10 sealed oracle
src/sim03/ src/sim04/    # legacy reference until replacement proof and approval
```

骨架每模块至少包含真实 owner/窄端口、可编译代码、composition wiring 或单独装配测试；不为所有子层建立空目录、不复制整个示意 ABI。当前允许一条合成最小路径启动、授权 fixture query、明确 unsupported、取消/停止、局部失败；test harness 可提供获准合成数据，生产默认 deny/unavailable，禁止伪 success/empty-complete 或生产配置选 mock。contracts 只复用 reference/S1-RC02-05/schemas/protocol.json 唯一 schema 及已证 codec；`adapter-sdk` 的正式出口须等待 #10 exact accepted ABI/授权合流，在隔离骨架分支只用私有窄适配接缝，不复制/发布竞争 SDK，不改 #10 冻结 package/lock/CI/制品/候选。后端入口进程内与独立可信进程共用业务装配，J02-G 尚未最终部署批准；不得提前实现两套业务内核。依 §6.1–3 J02 DAG 与 J03，实际 source/alias/re-export/dynamic import/bundle 检查拒绝反向依赖，测试不进入生产 bundle；schema hash/原协议及 oracle 不改。

**B. 共享骨架交付（一个工程基础包候选，归 #2；不按模块新增 Issue）**

**开工前准备与实际工程的边界（Final Readiness，2026-12-09；交接解释，不新增授权或验收）**：本轮文档/仓库准备只固定现行设计入口、F1–F5 及适用 TD 的决策和实证阻塞、保护 #10/PR21、确认依赖目标及候选、贡献/安全基础和工程范围；许可证、成员治理及需要用户决定的事项按各自路径处理。开工前不要求新 lock、Nx、Syncpack、完整生产构建、真实宿主、持久化或全部业务实现提前完成。M0 在获准后执行基准保护、实际工具链/制品可用性、历史原回归与隔离前提核验，产生可定位记录；M1 交付单一可执行工程骨架、实际 package exports/owner ports、lock/build/CI/真实 import graph、合成授权 query 及拒绝/取消/局部失败/关闭/重启。实际初始版本若不满足兼容/安全必须按既有备选及失败出口处理，不能改变重大契约或宣称真实生产能力可用。现有 `structure.test.mjs` 仅有限静态 regex、手列 exports 与生命周期探针，无法覆盖 side-effect import、re-export、alias、动态加载、bundle 或实际跨包解析全部路径；M1 必须以实际源码解析及正反例门禁取代/增强，不能将其当完整依赖验证。M1 并非完整 M2 R-101 业务实现，R-101 首个纵向切片按后续 J04 合流验证；#10 保持独立，F1–F5 已批准，不由工程自行改变已确认重大结构。

| 骨架交付 | 可执行退出证据 | 不得冒称完成 |
| --- | --- | --- |
| M0 baseline | 获准后固定设计 SHA、隔离分支、核实目标环境及候选制品；按各固定历史 checkout/旧锁复现适用原 typecheck/test、schema hash，保护 #10，记录当前无新 lock 的事实和环境/失败证据 | 未运行不声称通过；不提前要求完整 M1 新 lock/业务实现 |
| M1 workspace | 目标补丁及依赖经核验后生成审核单一根 lock，Windows 干净 checkout/锁定安装、所有实际包类型检查/构建、明确 public exports 和 backend/client 分图 | 非真实 DSH 兼容 |
| M1 module composition | 合成 harness 启动→fixture authorized query→unsupported/局部失败→取消/关闭→重启；无生产默认 mock、无真实网络/模型 | 非生产授权/SQLite/完整业务 |
| M1 architecture gates | 实际解析依赖和 bundle；正例通过，故意逆向 import、SDK/private DB、client/backend、oracle/生产依赖违规被拒 | 静态门禁不是隔离 |
| M1 continuity | SIM03/04 原测试、唯一 schema 及原独立 oracle 对照；禁止改 expected 使新实现通过 | 非所有 FR/XCON 验收 |
| M1 handoff | 每模块 owner/端口/依赖/入口/未实现清单，固定 artifact/commit、失败证据与局部回退 | 非 Task Ready 的自动授予 |

候选根命令：`pnpm install --frozen-lockfile --ignore-scripts`（如真实依赖必须执行安装脚本，先审核并明确批准其精确范围，不静默放宽）；`pnpm typecheck`、`pnpm build`、`pnpm test`、`pnpm architecture-check`、`pnpm test:integration`。该句原基准根只有 typecheck/test；当前 pre-M1 已有 typecheck/test/architecture-check/test:integration 的有限结构入口，完整 build、实际依赖图、Nx/Syncpack 与锁定安装仍是拟交付，见 B.2。以 §12 用户确认的现代目标版本策略、集中依赖治理及轻量 Nx 方向为准；根 scripts 通过 Nx 编排确定性任务，M1 验收保持全量无缓存基准与实际禁止缓存任务，历史 node/pnpm/TS/Ajv 版本仅回归参考；新依赖需完全开源可审计、许可/离线供应链/目标 Windows 兼容，Effect/renderer/driver 依 H probes，不预装所有备选。CI 单独验证目标 PR、least privilege、固定 actions/lock、无 secrets 或封存 oracle；不修改 #10 独立门禁，不依未合并 #27。

**B.0 当前 M1 技术基础覆盖与退出修正（2026-12-11，维护者确认补齐方向）**

**接手证据更新（2026-12-14）。** [#58](https://github.com/LordVenatagon/dsh-worknerve/pull/58) 已合入主线 `9475d61`，补齐 `1630f193` 缺少的窄 repository 持久操作、批次回滚和重开验证。下表记录 [#50 工程复验](../../reports/WN-M01-FOUNDATION-COVERAGE.md) 的适用范围。DSH Web 已实跑，Electron 桌面专项经批准后置。阶段结论与适用基准见卷首。

#37 原六项独立验收（e46f538）保留。复审发现 J04 对 canonical codec 的明确要求未进入实际验收，其他技术的优先验证/后置也缺少逐项承接。按 GOV-002 §8.4 增量复审，该缺口经 #50 补测并验收后，[维护者恢复了 #49 原合成范围](https://github.com/LordVenatagon/dsh-worknerve/issues/49#issuecomment-7692762785)。能力基线以新版本 WN-ENGINEERING-02 补登记 WN-M01-FOUNDATION-COVERAGE（不撤销 #37 事件）；旧 F01 1/1 仅适用旧口径，不直接比较不同基线百分点。

下表是 §12 到阶段交付/验收的增量映射，非第二选型规范；具体库版本、替代及 H/DP 判据仍以 §12/原领域契约为准。#50 记录执行证据并更新本表状态，其他当期设计要求仍须核对。

| 设计锚点 | 当期交付或后置条件 | 当前状态/责任 |
| --- | --- | --- |
| §12 workspace/build、依赖治理；J04 B.1 | 单一 catalog/lock、Nx/Syncpack、TS、真实 import/bundle 门禁；记录 esbuild 对 tsdown/Rolldown 替代理由和兼容边界，不重复引入构建工具 | #37 已验收；#50 已核对构建替代、许可、锁与缓存失效 |
| §12 source gates；J04 开工前边界 / B.2；J05 架构校验 | 逐项复用 #37 的真实 import graph、exports、客户端 bundle 与违规依赖负例；#50 对受影响的入口重跑，证明合法构建仍通过、违规依赖被拒。未找到对应证据的当期必需边界保持开放 | #38/#39 原证据保留；#50 复跑导入、导出和产物反例通过 |
| §12 policy；DD02 / C08 / J05 XCON 适用项 | #50 复用授权 ViewClient 的获准、拒绝、取消及资源释放证据，核对 scope/proof/fence/guard 各自 owner 与实际检查入口；不把 UI scope 或取消等同授权。事务内 fence/撤权交付与完整 C08 路径由 #49 及原 H/DP 门禁承接，未实证不得算通过 | 合成 A/B、取消与退订通过；生产撤权交付仍须按 H1/H2 实证，#49 仅覆盖合成范围 |
| §12 data contract、DD01/DP01、J04 M1 | 唯一 rc.2 schema + Ajv codec、适用 Result/Failure、实际正反例及原 hash；不改冻结资产 | #54 结构校验与 #58 精确 revision 反例通过；完整语义按 DP01 |
| §12 runtime core、H2/H3、DD03 | Effect 稳定核心优先验证 Scope/Layer、取消、关闭及故障恢复，采用后实际装配；失败以实证和适用决策记录替代，不自研通用机制 | Effect Scope/Layer、失败恢复、释放和重启通过 |
| §12 database/typed SQL、H3/DP、DD01/02 | node:sqlite 实际 version/source_id、最小事务/rollback、重启和资源关闭；窄 repository；完整事实/receipt/journal 留 M2；Effect SQL 仅净收益实证 | 窄仓储写入、回滚、重开及关闭通过；#49 业务数据模型后置 |
| §12 presentation shell/server-state、DD09 | React/Vite browser harness 经现有 ViewClient 消费 fixture，权限、取消、退订；完整 Atlas/虚拟化、主 renderer 按 H5 | Chrome 合成用例通过；PixiJS/Motion 等候选仍按 DD09/H5/M3 评估 |
| §12 host/composition/IPC、H1/H2 | 有界 DSH/Cordis 真宿主加载、React singleton、卸载；获准环境缺失则明确阻塞或经批准后置，生产 IPC/撤权交付仍按原门禁 | 真实 Loader 和 DSH Web 双端通过；Electron 专项批准后置 |
| §12 test/diagnostics、J05 | 保留 Node Test、补实际 Vitest/Playwright 或实证等价方案及浏览器正反例、基本资源/错误诊断；高级 tracing 按需 | Node Test、Vitest、Playwright 与基础错误诊断通过 |
| §12 adapter execution、H4/#10、DD05/08 | SDK/executor/public adapter 仅在真实 ABI、隔离、信任和授权满足后建立；无证 deny | 原明确后置；M3/M4 或独立授权实证，不造竞争 SDK |
| §12 reactive compute/state machines/UI primitives/advanced diagnostics | TanStack DB、XState、React Aria/Radix、OTel 等按净收益及 H/DP，在对应 M2/M3 验证或明确不采用 | 非当期强制安装，后续 DD owner/任务承接 |

**独立覆盖核对：** 以固定设计提交为输入，由非实施方从 §12、J04/J05 及适用 DD 枚举当期必需结果；逐项定位原证据、新证据或维护者批准的后置归属（责任、目标阶段/任务与触发条件）。B.0 是索引，不是完整性的自证；任何未映射的当期必需结果直接阻断阶段退出。

**修正退出门禁：** #50 对当期必需项提交真实入口、版本、依赖、正反例与 clean checkout 回归；优先实证项提交采用/替代/阻塞或批准后置证据。独立验证从 §12/J04/J05/适用 DD 反向检查任务及实现覆盖，并反证遗漏必需要求会使退出失败，不仅重跑既有测试。未完成或未获批准后置的当期必需项阻断阶段退出；后置门槛仍约束对应任务。#37 原证据可复用，不以安装数量、合成成功或历史 100% 替代本次验收。当时对 #49 的暂停已解除，原 M3/M4、真实企业及封存域边界保持。执行证据归 #50；B.1/B.2 原范围及历史证据保留。

**B.1 M0/M1 共享骨架实施包的执行契约（2026-12-09 原方案，阶段结论见卷首）**

基准 `35105d55e570ad1c59090382cc28d310e2f6357d`；复核 GOV001/002/003、§12 已确认依赖治理/轻量 Nx/净收益原则、§13.6.1–3、J03/J04/J05/J06、§16.3、§22.7.2.1、AGENTS 及 main 实际 tree、#2/#10/#29 与 PR #21 的公开文件清单、开放 Issue/PR。该固定基准根只有 typecheck/test、Node ^24.16.0、pnpm12.18.0、TS5.9.3/Ajv 与 SIM03/04；当时无正式 workspace。当前以 B.2 为准。主线目标是新版本工具链与一个可运行、可测试、可独立填充的骨架，而不是迁移模拟代码或预建完整业务。此节细化 B 表的具体执行与证据，不另设产品门槛、工程 Issue、时间承诺或人员分派；J06 F1–F5、真实 H/DP 路径及授权状态不变。

1. **保护 M0、明确真实冲突。** 实际 PR [#21](https://github.com/LordVenatagon/dsh-worknerve/pull/21) 仍 draft/open，head `8ed5a04f1d173034c02c8f3a303f432e0eaeee62`，20 个公开 changed files 中有根 package.json、pnpm-lock.yaml、tsconfig.json、.github/workflows/sim03.yml 四个预计共享修改点。未读取封存候选/隐藏 oracle。原 J04 的“并行”是独立分支/工作区和独立验证，**不是共享根配置无冲突，也不是可以直接合流**。获准后先记录 main SHA、现有 manifest/lock/CI/schema 与公开测试的 hash、原 Node/pnpm/TS 实际版本和结果，在隔离 checkout 运行原 typecheck/test；保留原 commit 和证据，不因迁移失败修改 oracle。M1 仅在其独立分支修改该分支根配置；#10 冻结分支/精确制品/独立运行器、lock/CI/SDK/候选不变，不 rebase/reset 对方分支，不访问隐藏域。由单一 integrator 在独立合流批准后读取公开变更，重新核对两边依赖和入口、用新目标 lock 重新解析（不手拼冲突 lock）、重跑旧/新公开回归；凡影响 #10 已冻结制品/运行环境/ABI 或证据适用范围，必须由原独立 Validator 确定是否需重验并先得到授权。未通过不得以 M1 的新 CI 或新环境替代 #10 证据。若需保留旧环境，使用固定历史 checkout/原独立验收环境，不把两套生产 workspace 和根 lock 长期并存；不默认新增第二 lockfile。#29 Deferred，M0 不是重建其独立环境的授权。

2. **workspace 最小落地顺序。** 单一根 packageManager/engines、pnpm-workspace.yaml 默认 catalog、pnpm-lock、Nx 本地核心、共享 TS 配置；实际 packages/contracts、packages/worknerve、packages/presentation 及 dsh-plugin 的可编译中立装配接缝按各自角色建设。宿主真实导入/注册须经 H1 实证，未证时只在公开 harness 运行，不能假装真实 DSH 插件已安装。adapter-sdk/executor/public-adapters 为目标物理边界而非 M1 空目录配额；#10 exact ABI 及 H4 未满足前，只在 worknerve 内使用私有 synthetic source port，不创建竞争 SDK、生产 executor 或未经授权的平台包。六域与四个 kernel 的最低交付是有实际职责的类型/窄 port、可编译实现或明确 unsupported/deny 的可执行行为、装配或独立边界测试；不机械复制 domain/application/ports 子目录，不造通用框架。纯域无 Node/React/Effect/IO；运行时/应用可复用 Effect stable core，不向 contracts/SDK 泄漏 Effect 类型；唯一 composition root 持有受信资源，退出释放，不让 DI 容器变成动态服务定位器。Data/Transaction 仍单 owner。合成存储/host/授权 fixture 只能由 tests/harness 显式注入，生产 composition 没有 mock 配置后门；未证真源、授权、executor 或 host 时明确 unavailable/deny。SQLite/Effect/DSH 真实路径分别受 §12 H/DP；有影响重大依赖的 probe 失败不能靠 mock 宣称生产通过。

3. **最小可运行路径及独立预期。** 合成 fixture 由测试侧固定为两个主体 A/B、两个需求 R-101/R-102，A 只获准 R-101，B 只获准 R-102；使用原 R-101 的 12-18 计划样例（仅公开开发输入，不是 #10 oracle）。M1 必须真实启动可关闭 runtime，固定 scope 的 A query 只返回 R-101 与获准最小字段/质量，B 只返回 R-102；A 请求 R-102 按原 CTX/C08 安全不可用语义且不泄漏存在性；未知能力返回 unsupported，未提供源覆盖不得 empty-complete；取消已排队查询、模拟资源获取失败与重启后旧 handle/generation 拒绝，关闭一个 UI 订阅不停止 runtime，关闭 runtime 后不再接纳业务请求，重复关闭不泄漏资源。至少一条实际客户端 harness 通过同一 typed facade/ViewClient 查询并展示授权结果，不能全部用写死 UI 或仅由测试直接调用内部假对象。M1 不要求真实采集、持久事实提交、完整 Reactive/PER、真实用户权限和 Atlas 体验；M2 才接 read-unit 原子提交→journal→authorized Context→Perception→Atlas R-101 改期/失败/恢复/撤权/重启，沿 J03/J05 独立预期。M1 的合成结果不冒充 M2/FR/P2 通过。

4. **工具链与根命令的实际职责。** 参考已确认 §12；本轮复核官方 [pnpm Catalogs](https://pnpm.io/catalogs)、[Syncpack catalog policy](https://syncpack.dev/version-groups/catalog/)、[Nx inputs](https://nx.dev/docs/reference/inputs)、[Nx affected](https://nx.dev/docs/features/ci-features/affected)、[Nx cache](https://nx.dev/docs/features/cache-task-results)。pnpm 安装/声明/lock；Syncpack 检查直接依赖 catalog 漂移；Nx 只执行实际 workspace 项目的 scripts、任务依赖和确定性缓存。根共享 schema、catalog/lock、TS/构建配置、公开 fixture、相关工具链/OS 输入纳入受影响及缓存判定；不依赖 SaaS 或自动观测输入。Nx project graph 不是 worknerve 内部 import DAG，也不是 bundle/信任证明；仍用包内实际解析图及 bundle 正负例。候选根接口以 B 表为准：`pnpm typecheck`、`pnpm build`、`pnpm test`（保留原 SIM03/04 可独立运行入口）、`pnpm architecture-check`、`pnpm test:integration`；增加 `pnpm check:deps` 为依赖政策入口、`pnpm dev:harness` 为显式公开合成启动入口，名称为建议可逆细节。typecheck/build/纯单测可声明依赖及可验证的本地缓存；architecture gate、集成故障/真实环境/独立验收默认无缓存；CI 首次及正式验收均全量无缓存。实际验证直接依赖 literal 漂移、隐式 import、客户端 backend 可达、纯域 IO/Effect import、反向私有 import、动态/重导出绕过、根 schema 或 lock 改动、禁缓存目标执行及 clean checkout build；每个负例必须确认真正失败，不得只展示配置存在。安装脚本采用审核允许清单与实际可用安装方式，禁止默许全部脚本或用 ignore-scripts 后缺失必要制品却称安装成功。目标版本由授权后的干净安装/实际 Windows/Node/peer/许可证/供应链验证锁定；不强制现在锁所有实验依赖，不启用 Renovate bot/Nx Cloud。

5. **单一骨架包的交付与合流条件。** M0+M1 归 #2，先获独立授权，建议一条独立工程 PR（可分小 commit），不按每个目录开任务。顺序：M0 基准/原回归→workspace/依赖与架构门禁→contracts 与唯一装配入口→合成 owner ports/授权查询→presentation harness 与关闭/失败/恢复→干净安装、全量 CI 和独立接手。交付包含 base/head SHA、实际版本与依赖许可清单、公开 fixture/独立预期、实际命令及退出码、pass/fail/skip、真实源码/依赖图及负例日志、harness 启停记录、#10 不受影响证据和预计共享根冲突清单、每个模块 owner/入口/未实现/依赖/下一工作范围；失败按局部回退，不撤销历史验收。完成条件是 B 表各适用项有实证、上述合成行为通过、未证生产能力显式 unavailable、共享 integrator 可独立接手；M1 PR review-ready 不等于已 merge/用户验收，更不等于 M2/生产 Ready。M1 之后按现有 K/B/X 轨分责：K 可信事务/权限/Reactive，B Adapter/Integration/Evolution 与 Context/PER 领域能力，X Binding/DSH/Atlas；可在同一固定公开 contract/fixture 并行，首个 M2 纵向切片尽早合流，不等待所有领域齐全。任何 H probe 仅阻断受影响真实路径，#10 正式 ABI 合流单独等证据与授权。

本轮只读取权威设计、公开 tree/Issue/PR 文件清单与工具文档，未安装、构建、运行 CI、改源码/任务或访问 #10 封存域。当时未获用户批准 F1–F5 或 M0/M1 实施。现 F1–F5 已批准，M0/M1 实施仍未获授权，不宣称 Task Ready。下一动作是剩余 TD 缺口复核；若获独立 M0/M1 授权，则据本节及 B 表创建/复用一个共享骨架任务入口，先再次查重及确认 base/分支/写入边界，不提前创建 M2+ 任务。

**B.2 main 结构预落位及历史验证脱离（pre-M1，2026-12-09）。** 用户明确直接整理 main 的正式工程结构，旧模拟是验证证据而非生产结构基础。采用 [原结构候选](https://github.com/LordVenatagon/dsh-worknerve/blob/e8a7912b7d6c3b45e261be5c112b07e40ad69eb5/docs/architecture/software/ENGINEERING.md)，实际 packages/、tests/ 与 verification/legacy/sim03-04/ 已落位。四个 private workspace 包、六域四 kernel 声明、developer composition、backend/client 独立入口与有限结构 smoke；尚无产品业务端口、实际授权、持久化或真实宿主。根目录只编译/测试 packages 与正式新测试，不再依赖 SIM03/04 或旧 Ajv/Node types；历史验证按 [固定原 checkout](https://github.com/LordVenatagon/dsh-worknerve/tree/e8a00f1a1974cf487de151bd20bf9b2c45d79023) 复现，复用相关业务行为时对原 oracle 做适用差分，不为历史工程保留双根依赖或锁。主线旧 lock 与旧 SIM03 workflow 从工作树移除、历史和原分支保留。Node26 LTS、pnpm12.27.0、TypeScript7.0.2 是实际根配置中的安装候选；[pnpm 发布记录](https://pnpm.io/blog/) 与 [TypeScript 7.0.2](https://github.com/microsoft/TypeScript/releases/tag/v7.0.2) 支持候选版本，尚未实测目标兼容。正式 M1 仍须生成审核新 lock、验证目标 Windows/Node/TS、Nx/Syncpack、完整源码/bundle 门禁、公开合成业务路径及适用原 oracle；参考 [文档导航 §5](../../README.md#5-仓库资产与证据维护) 实际 4/4 结构 smoke。#21 不合并、不改封存域；以后只在授权及 exact 验收后按新 main 接入适用能力，禁止用原根配置覆盖新主线，影响原证据的改动由独立 Validator 判断重验。B.1 与前段旧根现状为其固定基准的历史事实，不再作为当前根目录说明。此次为仓库结构预落位，不代表 F1–F5/完整 M0/M1 授权、Task Ready、生产实现或发布。

**C. 三条主要工作轨（2–3 名贡献者 + Agent；工作包而非当前 Issue）**

| 工作轨 | 主责任/唯一共享边界 | 可并行首批产物 | 合流要求 |
| --- | --- | --- | --- |
| K：可信业务核心（归 #2/#8） | Data/Transaction/Auth/Reactive、contracts、composition；共享 schema/lock/root CI 由指定 integrator 管理 | H3、原子提交/receipt/journal、授权/guard、basis/dirty、独立 fixture | M2 R-101；XCON01–09/12–17/29 适用验证 |
| B：接入与业务认知（归 #8/#16） | Integration/Adapter/Evolution/Context/Perception；与 K 通过 owned ports | 确定性采集、映射、查询、感知纯规则、纠偏 fixture；H4 与 #10 真实 ABI 合流前不启用未证 executor | 当前事实→授权查询→感知；纠偏、个人生命周期、可靠性 |
| X：产品体验与 DSH（归 #16/#23） | presentation/dsh-plugin/Binding；不直接 import core private/DB | Render Lab、合成 authorized view、Atlas、H1/H2 native identity/locator/delivery probes | 实际授权 view、绑定与活动、原 P2 等价覆盖、真实 DSH |

#10 原 Builder/Validator 独立轨在所有阶段保留，不分配给可访问对方封存资产的人员/Agent。#5 真实 GitHub 路线单独授权后可并行开展最小只读调查/能力核验，不依赖所有产品功能完成；正式接入复用同一 Adapter/Context 生产接口、已接受 SDK 与安全前置。只有两位实际贡献者时 K 与 B 由同一负责人协调、X 独立推进；三位时可各一工作轨。感知规则/Atlas 等可以在公共 fixture 与静态 contract 下先实现，不要求核心所有代码完成。具体人员、Agent 数量、工期不预设、不自行认领。

```mermaid
flowchart TD
 M0[Protected baseline and independent regressions] --> M1[Executable common skeleton]
 M1 --> K[Trusted core: facts / auth / txn / reactive]
 M1 --> B[Integration / Adapter / Evolution / Context / Perception]
 M1 --> X[Presentation / DSH / Binding]
 K --> V[M2 synthetic vertical slice]
 B --> V
 X --> V
 T10[Existing independent #10] --> ABI[Exact accepted ABI / authorized merge]
 ABI --> M3[M3 full connected perception integration]
 V --> M3
 H[H1-H5 bounded probes] --> M3
 P5[#5 authorized real GitHub probe] --> M4[M4 three real public platforms]
 M3 --> M4
 M4 --> EP[Original EP01-08 assessment]
```

图为实施依赖而非任务授权；H1–5 可按实际独立范围提前，单个失败阻断相应受影响路径，不强制阻塞其他获准开发。M3/M4 的生产 ABI/真实执行依实际证据，#10 独立验收不是 M1 或纯领域实现的全局前置。无已接受 SDK 前 synthetic trusted provider 只能作为测试输入，不得自称智能 Adapter 成功。M2 在已有 read-unit/authorized query 基础上加最小 Perception 与 Atlas 合成 Provider 纵向演示，覆盖 source 18→20→22、duplicate、失效、旧计算和 restart；不要求完整 P2/UI 或真实 Agent/企业。先有真正完整路径，再扩展各域，不在 M2 末尾才首次集成。

**D. 并行工作的合流协议（候选，复用 GOV001–003/AGENTS）**

- 只在获得对应独立授权后建立 branch/worktree。每个实现记录 base SHA、写入范围、owner contract 版本、fixture、适用独立预期和不影响 #10 的证明；共享文件（schema/SDK/root manifest/lock/composition exports/CI）指定单一 integrator，领域负责人不各自改公共 ABI。不要以统一根分支名隐式授予 push/merge 权限。
- 共享接口调整先通过 owner 与相邻消费者核对，兼容增量与破坏性变更区分；后者按 GOV003/ADR 与用户批准。每条轨以小而完整的可测试 PR 提交，跨域以固定 artifact/fixture 版本合流，重新验证受影响合同；不让各领域长期使用不同版本 contracts。
- 通过 M2 合成业务链的 PR 集成证据后，才将相应模拟调用切到新入口。旧代码/测试仍保留，生产只有一个事实 writer；不长期双写或复制用户私有 DB。并发回归失败只阻断合流与受影响能力，不吞测试、不改 oracle、不提前删除已接受旧切片。
- 每个真实平台/host probe 记录精确环境、授权范围、命令、输入/expected 独立来源、实际结果、限制、SHA；共享交付后复查实际最新 main，正式合并/发布由用户独立批准。无证实际环境、敏感路由/隔离失败须标 blocked，明确替代与回退，不假设成功。未有充分团队资源时按 K→最小 B/X 纵向合流串行，不以虚构并发数量/工期评估进度。

**E. 现有需求/任务映射（不是新增任务单）**

| 现有权威 | J04 建议处理 |
| --- | --- |
| #2 第一代目标 | 统一基础骨架候选及总体 M0–4 验收；后续申请一个共享基础实施包，先查重、用户批准 |
| #8 T02 | #10 原轨保持；#11–14 Deferred，在 J05/J06 后按原验收与新结构核对可复用、合并或替代方案，未经批准不变 |
| #16 T03 / PER | 感知及 Atlas 的新工作范围映射到 B/X；#17–20 历史验收仍需覆盖，不恢复 |
| #23 T04 / CTX | DSH/Binding/Context 的新工作范围映射到 X/B；#24–26 仅追溯，不恢复 |
| #5 | 独立最小真实 GitHub 只读授权与证据；不在本任务实现全平台或真实企业 |
| #28/#29 | 治理/环境另轨；不新增产品强依赖，不覆盖 #10 独立域 |

下一步 J05 收敛各工作轨的实际证据（FR01–13/P2 37 ID/SIM/EP01–08/H1–5/XCON01–30/PER/CTX），J06 确认重大决策与 TD01–08 后再提出实际任务合并/创建计划。无本轮新增任务、实施授权、排期、人员分派、代码或依赖改动。

**J04 工程反向反馈执行（Accepted，2026-12-10）。** 按 [GOV-001 §4.1](../../DEVELOPMENT-GOVERNANCE.md#41-工程反向反馈与分级设计变更gov-001) 分级；每轨可自主完成 L0/L1、提出 L2/L3 设计差异及获准隔离验证。共享 integrator 协调受影响 owner、契约/lock/exports/迁移及合流；不得以既有设计或某轨原作者意见否决反例。仅阻断受影响路径，旧危险路径 fail closed，独立安全轨继续；未决反馈记录责任、下次检查及解除条件。批准修订后同步设计 owner、代码与受影响任务基准，按 GOV-002 §8.4 增量复审。#10 独立冻结制品、隐藏 oracle 与授权不变；不因此启动 M0/M1 或创建任务。

#### 6.6.5 退出条件与下一轮

迁移设计候选的可交接证据：明确 source/target/复用/淘汰边界，M0–4 的进入与失败出口，实际 Issue 依赖和并行冲突，H1–5 与 XCON-01–30、原 SIM/FR/P2/EP 之间的验收衔接。骨架先行方向已确认；尚待确认具体骨架验收参数、共享基础任务归属及独立实施授权；工程环境实际版本、SDK ABI、WAL/OS/DSH 信任与真实性能、CI 迁移和 schema 物理 DDL 需实证，若改变重大结构走 ADR；不能将当前候选标 Theory Complete/Task Ready。真实代码/test/CI/host/企业均未运行，不创建新 Issue、不更改状态、不分派、不安装、不重写已有资产。下一阶段 DD-12 统一测试、验收及工程交接：收敛已有独立 oracle、30 项 XCON 与 H1–5/FR/P2/EP 的映射、真实可执行证据与失败判据、任务独立接手入口，避免重复矩阵或以全部理论通过替代实际工程；之后按 GOV-002 TD01–08 复核、收敛现行/历史文档并经用户确认。


<a name="dd-12"></a>

### 6.7 DD-12 统一测试、验收及工程交接（Review candidate，2026-12-09）

基准 [4236580](https://github.com/LordVenatagon/dsh-worknerve/commit/42365802f225029b01e124d56b971ce496f89707)。复读 GOV-001/002/003、AGENTS、FR、产品路线、§13.6.1–6、main tree、package.json、SIM03/04 测试源码/独立 oracle 路径及 CI 配置、既有工作项列表。用户要求 DD12 后另开会话，从外部成熟项目反向验证架构，并依次审查每个 DD 的实际工程就绪性。本轮交付待独立审核设计基准，不自评最终 Theory Complete，不开启 DD13；仅在 Connected Perception 当前优先切片范围内收敛。后续任务工作台、系统 Adapter 等仍属第一大版本后续规划，不提前实施；多宿主后置。模型画像 V1 仅被动记录，不依赖画像做在线决策；不作为主链前置。原 FR/P2/EP、rc.2 候选、Atlas 及任务授权不变。

#### 6.7.1 证据结构与复用

采用同一验证链的六个层次，不引入六套框架或新发布门槛：
```mermaid
flowchart TD
 O[Independent business oracle / original contract and Atlas] --> S[L1 Structure and composition]
 O --> D[L2 Domain behavior]
 O --> C[L3 Cross-module contract]
 S --> V[L4 Vertical business slice]
 D --> V
 C --> V
 V --> H[L5 Actual host and source evidence]
 H --> A[L6 Independent acceptance / EP and FR]
 F[Faults / negative cases / differential oracle] --> D
 F --> C
 F --> V
 F --> H
 A -. evidenced design gap .-> O
```
层次不要求严格串行，测试可独立运行；最后的证据反馈只能经 GOV-002/003 修订权威预期，不允许实现反推 oracle。

| 层次 | 可执行验证方法 | 既有资产/限制 |
| --- | --- | --- |
| L1 | workspace 锁定安装、类型检查、实际入口构建、正反 import/exports、backend/client 产物与合成启停 | §13.6.3/M1；当前只有 root 单包及 typecheck/test；正式骨架脚本尚不存在 |
| L2 | 固定 clock/seed、原始输入和预期的纯算法测试；实际临时 SQLite、HTTP server/fixture、并发 barrier 与故障注入 | [SIM03](../../../verification/legacy/sim03-04/tests/sim03)、[SIM04](../../../verification/legacy/sim03-04/tests/sim04)、[S1](../../../reference/S1-RC02-05)、[SIM02](../../../reference/S2-SIM02)；现有通过历史不证明目标实现 |
| L3 | 真实 owner port/DTO/schema、授权 fence、receipt、依赖 basis 与版本相容；跨模块共同 fixture 不用 mock 代替目标实现 | §13.6.5 XCON-01–30；ED/C08/PER/CTX 原契约 |
| L4 | 合成原始平台输入贯穿目标结构，比较独立 oracle 与合法投影、变化事件、UI/Agent 消费；旧新实现差分仅作辅助 | [FR 组合 R-101](../../FIRST-RELEASE-GATES.md)、§22.7、M2/M3；不同进程/owner 均真实运行才可称对应整合通过 |
| L5 | 真实获准 DSH/Windows、浏览器、SQLite/文件系统、授权公开平台、安全隔离、资源采样及恢复 | §12 H1–5、EP、冻结 P2；模拟和官方说明不是实际部署证据 |
| L6 | 独立 Validator 按 exact commit/artifact/fixture/environment 审核；用户确认对应任务与正式门槛 | AGENTS、ED04、FR/EP、Issue/PR；独立验证不等于发布授权 |

历史 SIM03/04 精确命令（在 [固定原 checkout](https://github.com/LordVenatagon/dsh-worknerve/tree/e8a00f1a1974cf487de151bd20bf9b2c45d79023) 执行前核对工具链和锁文件）：Node 24.16.0、pnpm 12.18.0，`pnpm install --frozen-lockfile --ignore-scripts`、`pnpm typecheck`、`pnpm test`。参考 Python/JS 资产按其自身 README/测试入口执行，独立保留原版本。原 [.github/workflows/sim03.yml](https://github.com/LordVenatagon/dsh-worknerve/blob/e8a00f1a1974cf487de151bd20bf9b2c45d79023/.github/workflows/sim03.yml) 只监听 engineering/sim03-http 与 codex/sim04 push，已从新 main 退出；历史分支若清理，仍使用上述固定 checkout 及原锁复现，不依赖旧分支名继续存在；不推断新 PR 已受 CI 保护。M1 经授权后增加真实 workspace build/architecture-check 和合成 smoke 入口（名称候选，以实际代码为准），锁定依赖、Windows 执行、最小 CI 权限，检查失败能阻止交付；不修改 #10 封存验证通路。此轮未执行任何命令。

成熟实践对照（2026-12-09）：[SQLite testing](https://www.sqlite.org/testing.html) 的崩溃、I/O、OOM 与恢复故障测试，支持在应用事务/receipt/journal 边界注入失败而非只测试正常提交；不意味着 SQLite 已替 WorkNerve 验证所有者、应用事务和实际 Windows 文件系统。[OpenFGA CLI](https://github.com/openfga/cli/blob/main/README.md) 支持独立模型测试，借鉴先定义授权正负预期、再测试实际执行；模型断言不能代替端到端缓存/撤权/历史交付检查。[Temporal TypeScript testing](https://github.com/temporalio/documentation/blob/main/docs/develop/typescript/best-practices/testing-suite.mdx) 的时间跳跃与测试环境支持确定性定时/超时场景；WorkNerve 使用可注入时钟和显式调度，不因此引入工作流平台，也不用虚拟时钟证明真实资源性能。上述为公开文档机制对照；独立会话另做固定源码级反向审查，不称已完成该审计。

#### 6.7.2 现有验收 ID 的追溯（索引，不复制规范）

下表是 §13.6.5 三组 XCON 的覆盖入口，全部 30 项仍以原逐项 oracle 为准；H1–5 仍以 §12 为准，FR/P2/EP 的正式预期只由原所有者维护。工作轨沿 J04 §6.6.4，不表示任务授权；#17–20/#24–26 已取消，原验收义务保留在 #16/PER、#23/CTX。#11–14 Deferred，#10 独立实施不变。
| XCON / 主要行为 | J04 工作轨（候选） | 相关真实探针 / 正式门槛 |
| --- | --- | --- |
| 01–05 原子提交/重复/迟到/往返/隐藏 | K/B | H3/H5; FR01/02/03/04/08/09/11/13; EP02/06/07 |
| 06–10 撤权/恢复/混合 basis/覆盖/seen | K/B/X | H2/H3/H5; FR08/09/10/11/13; EP04/06/07 |
| 11–15 核实/guard/激活/纠偏/并发 | K/B | H3/H4; FR05/06/07/08/09/11; EP03/05/08 |
| 16–20 撤权/崩溃/回滚/实例/恢复 | K/B/X | H2/H3/H4/H5; FR06/07/08/09/10/11/13; EP05/06/07/08 |
| 21–24 caller/确认/幂等/取消 | K/B/X | H1/H2/H3/H4; FR06/07/08/09/10/11; EP04/05/06/08 |
| 25–30 查询/分页/订阅/缓存/回执 | K/B/X | H1/H2/H3/H5; FR08/09/10/11/13; EP04/06/07 |

不把 XCON 通过视为覆盖所有门槛：FR05/EP03 的未知平台 exact candidate 盲测继续由 #10/ED04 独立验证；FR12 需获准真实企业环境，EP01 需至少三个不同业务特征的真实公开平台，#5 及后续真实接入授权独立；FR13 原 P2 全部 37 个 D/T/N/A/I/P/Q 的能力、体验、物理手势及资源回归必须逐 ID 追踪（具体参数按产品路线替代原则），不能由工作台截图或 XCON 替代。FR01–13、EP01–08、H1–5 全部由以上索引与原专属门槛覆盖，但本索引不是执行结果。每个任务选择实际适用的逐项 ID，记录 N/A 原因，不靠测试数量计算完成率。

#### 6.7.3 测试如何实际执行（复用 R-101 与 XCON 的原预期）

统一测试 harness 行为要求，不要求新通用测试引擎。每个 case 具有 oracleRef、fixtureRef/version、初始事实与账号/permission/semantic basis、外部输入序列、明确 clock/barrier、触发真实 owner 入口、应有与禁止输出、清理及重启验证。业务预期先由 FR/SEM/C08/PER/CTX/XCON 定义，不读取目标数据库的输出生成预期。合成 fixture 可公开；#10 未见样本/隐藏 oracle 由独立域控制，Builder 不读取、不改用例、不获得预期或可反推出隐藏输入的反馈。测试 harness 只能在 test/dev 入口注入，生产不接受任意 fake actor、clock 或 provider。至少下列关键场景用于接手演练（不是新 FR）：
- XCON-01/02：给定 R-101 原计划12-18，合法读单元提交 current=12-20；校验原计划、当前事实、单次事件、同事务 checkpoint/receipt；相同命令与 digest 重放返回原合法 receipt；改变 digest 拒绝。失败判据：漏/多 event、事实与 checkpoint 半提交、改写 originalPlan。
- XCON-03/04/07/08：在 capture(B1) 后暂停计算，提交第二次改期后放行旧计算；不得覆盖当前 basis 或清新 dirty。提交后丢弃 wake，再以同一临时 DB 重启；从 durable 记录补偿或安全 reset。比较独立全量业务预期、合法投影和实际增量；不只比较实现调用次数。时间跳跃、不同源不可用、旧 delta 另按原 case 注入。
- XCON-06/16/29：分别在抓取、事务入口、计算完成、准备 frame 与交付之前设置 barrier，可信路径撤权后再释放旧操作；区分已提交内部事实与未发外部内容。断言已知撤权后所有相关受管 query/receipt/cursor/cache/UI/Agent 新交付均拒绝，隐藏计数/关系/错误信息不泄漏，其他合法账号不受误伤；重授权新基线不复活旧句柄/伪实时。失败须停止受影响集成，不能仅标 UI 缺陷。
- XCON-12–19：已核实错误触发局部 guard，批准 D2 不等于已修正；在 activation、correction、release 的各事务前后分别终止测试子进程，用真实临时数据库/合法回执恢复；断言当前 active generation、guard、case 与实际实例 closure，一次正确纠偏不伪造 business event，未知/其他实例不宣布恢复。不将模拟进程退出称 OS 断电；真实存储探针 H3 另测。
- XCON-21–30：调用公开/可信入口而不是私有函数模拟通过，伪造 caller、confirmed、任意 handler、hidden sort、cursor、旧 stream、scope 切换与迟到回执均有负例；同时验证合法命令及明确获准空集能成功，避免全部拒绝的假通过。正常路径与负例至少各一个可故意破坏实现的检测例（例如关闭 fence 检查或丢弃 dirty，限测试分支），证明断言真的会失败；不得部署变异实现。

**从同一次改期反查交付证据。** 沿用 [J03](STRUCTURE.md) 的 XCON 编号与独立预期。对同一合成来源保留一条无故障对照，每个故障从相同初态单独运行。对账时关联输入修订、实际提交、可见结果和各自回执，不记录凭单正文。只使用获准的测试观察入口。

| 注入位置 | 必须分开的观察 | 判失败的例子 |
| --- | --- | --- |
| XCON-23/24 提交前断开、提交后丢响应 | 对比实际提交数、客户端提示、重开后的查询与尝试次数。只有可证未提交才按原命令规则重新执行 | 后端已发布，界面却提示失败并允许再发布一版 |
| XCON-25/26 两页间改期，另作隐藏变化对照 | 比较拼接结果与独立列出的同一授权切点全量结果，记录令牌重放后的总消耗。缺少续页接口时单列未测 | 用拒绝未知参数证明分页通过，或只对比总数而漏掉重复项 |
| XCON-27/28 先丢整次通知，再单测仅丢快照 | 保持原连接和心跳，无后续写入。用另一读取者核实已提交版本，分别记录原订阅的恢复与新订阅首帧 | 只重启进程或手动刷新后读取成功，原连接一直把旧数据当作当前结果 |
| XCON-29/30 在途报告、撤权与迟到回执 | 核对点击、命令发出、宿主收件、授权生效、旧视图清除各时点。另在保留授权时检查旧已读和宿主接受是否只影响对应变化 | 本地已清屏但撤权未发出，或旧回执吞掉下一次变化 |

回归范围随证据变化确定。修改回执匹配时复验重复、错主体和跨代次，修改订阅恢复时复验静默连接、撤权和取消。只验证过隔离函数或模拟流时保留该层结果，正式装配和安装版仍按原 L1–6 要求分别判定。
- §22/FR13：用冻结 Atlas 原样及原 P2 的独立期望比较真实工程 Provider；500 行、滚轮/触控板、主题、抽屉、动效及原位变化；收集 render/long-task、CPU/RSS/IO、队列、延迟分布、重复 mount/dispose 等，仍有效的业务/安全约束保留；原视觉/性能实现参数按 Atlas 替代原则，以等价或更强体验、实际对照及用户确认后的阈值为准，不发明 SLA。测试数据和实际 reduced motion/attention 设置明确记录，不把配置禁用动效当通过。
- V1 模型画像记录：仅在另获准实现时检查实际可信 attribution、数据包版本与 provenance、unknown、离线及禁外发；切换/缺少/错误画像不得改变主链模型选择、权限、任务调度、业务事实、用户提示或完成判定；采样关闭不影响主链。不新增 Matcher 或评测前置门禁。

#### 6.7.4 工程任务退出与证据交付

沿 AGENTS/FR 现有证据结构，工程任务的验收记录以对应 Issue/PR 为唯一入口；不另建重复进度系统。建议每个实际用例记录以下最小字段（可采用 Markdown 表或现有测试报告 JSON，不新增公有协议）：
```text
taskId / requirementRef / caseId / oracleRef@version
designBaseSHA / implementationSHA / exactArtifactDigest(if applicable)
environment: OS, Node/pnpm, SQLite, DSH, browser, dependency and fixture versions
preconditions / test command or reproducible steps / clock-seed-barrier
expected / prohibited outputs / observed results / pass-fail-skip-blocked + reason
evidenceRef / cleanup-recovery result / limitations / reviewer / next action
```
记录结果应可追溯真实环境；不在 public CI/报告包含凭据、真实企业私有数据、隐藏 oracle。红线（安全/权威/数据丢失/原门槛被降低/伪造结果）失败不允许对应切片验收；临时环境或权限不足标 blocked，未执行标 not-run，不能 skip 后声称通过。可逆局部性能调整归工程；重大结构、权限、共享 ABI 或业务语义缺口转原所有者 ADR，保留失败证据、影响范围和独立切片进展。证据区分静态、历史参考、当前合成、当前真实及用户验收，不相互替代。

M0 复现旧基准；M1 骨架只要求 §6.6.2 定义的可执行结构、拒绝未实现路径、真实装配/依赖负例、资源释放与旧回归，不要求所有业务功能；M2 首个纵向合成切片对原 oracle、XCON01–09 适用项和权限/失败路径；M3 各领域逐步落实 XCON/FR 并独立合流；M4 获准真实平台、H1–5、EP 全部证据，正式 FR/P2 仍单独用户验收。#10 在途独立盲测不因 DD12 或审核改变；#11–14 Deferred，#17–20/#24–26 已取消不恢复，#5 另获真实读取授权；骨架及补齐证据见 #37、#50，#28/#29 治理/验证环境另轨，不默认激活。局部 probe/合成测试与完整任务 Ready 明确分开。


#### 6.7.4.1 Phase III J05 验证执行与独立证据收敛（Proposed，2026-12-09）

基准 `25938f24468fb3d2f5ec99d668acb0bb1fd36791`。复读 GOV002/003、FR01–13、EP01–08、H1–5、XCON01–30 的现行索引和 J03/J04、P2 原件 37 ID（blob 9974817fc922441aaa4ade9b7dec65e9b0e8a017）、SIM03/04 runtime.test.ts（4c07353/1e4e046）、CI 与 #10 公开状态。L1–6 原验证结构保留，以下细化实际执行与证据判定，不新增门槛、重写 oracle、开工或批准任务。FR 中原 P2 分类映射同批替换为逐 ID 候选（能力覆盖保留，旧具体视觉参数可替代，不自动批准新阈值）。J04 三轨 K/B/X 为候选组织；#10 原独立域、冻结 SDK、PR #21、独立验收继续，不向普通测试暴露隐藏 oracle。

**A. 独立预期与测试分工。** 普通局部实现允许 Codex 自写单元测试；关键领域语义和 XCON 预期先由原 owner 权威与独立 fixture 定义，不读取被测输出反写 expected。Builder 可以实现适用测试入口、公开 fixture、测试注入接口，但不得修改独立 oracle 来通过；同一 Agent 生成实现及测试仅为实现方证据，不算独立验收。独立 reviewer 在固定 implementation SHA/artifact、测试输入及预期下复现正负例；#10 保持原严格封存 Builder/Validator 分离，其他普通任务不机械建立密封环境。独立人员/Agent 不可用则标待独立复核，不以同会话自查或代码覆盖率替代。任何 oracle 修订必须记录原依据、真实缺陷、用户批准（重大语义/门槛），旧预期与失败证据保留 Git 历史。实际 SIM03/04 源码复核：SIM03 test 第126行使用独立 oracle 逐 checkpoint 校验 phase/completion/plan/revisions/deployments，并有跨主体撤权；SIM04 第31行校验 orchid/cedar 不同映射、partial/complete/未知、稳定身份和关系。它们是可复用历史测试结构，不是本轮执行结果或正式软件验证。

**B. 一份验证链，按实际风险执行。**

| 门禁/实际时机 | 验证入口（命令候选沿 M1） | 独立预期及失败处置 |
| --- | --- | --- |
| M0 基线 | 当前存在的 typecheck/test、锁定依赖、原 schema hash 与 SIM oracle | 原已验收切片不重写，复现失败先核实；#10 不受迁移干扰 |
| M1 每个共享骨架 PR | typecheck/build/test/architecture-check、实际 workspace/client/backend bundle、合成启停 | 正/负 import fixture、伪 scope/未实现拒绝、无残留资源；失败阻断骨架合流 |
| M2 纵向合成切片 | test:integration（拟交付）真实 owner/临时 DB/HTTP/fixture，R-101 18→20→22/ABA/撤权/重启 | 原独立期望逐事实、event、checkpoint、receipt、dirty、可见结果；不能以旧新相同或 UI 截图代替 |
| M3 领域合流 | XCON01–30 逐 case、ED/PER/CTX/SEM 适用 oracle、原 SIM/FR | owner/basis/guard/receipt/权限契约；失效停止对应路径，独立不受影响轨继续 |
| M4/实际环境 | H1–5、EP01–08、P2 37 ID、实际授权真实公共平台 | 实际 DSH/Windows/SQLite/物理触控板/平台证据；缺环境 blocked，不用合成补写真实结果 |
| 发布 | FR01–13、原 S/G/P2/EP 与用户验收 | FR12 实际授权企业单独满足；#10 FR05/EP03 exact 独立 oracle，不以普通 CI 替代 |

CI 可并行运行合成/静态层，PR 的实际变更范围决定受影响的回归（共享 schema/SDK/fence/事务/owner 或架构门禁变动扩大覆盖）。正式合流执行适用全链，不以 CI green 自动验收；真实环境敏感资料仅获准本地保存，公开证据脱敏且保留可审核来源。#10 不访问、不搬运封存 oracle，不改变原门禁/候选或权限。当前 main 只有 typecheck/test，sim03 CI 历史分支过滤仍未覆盖普通新 PR，M1 需实际实施和负例证明，不能声称已设置 branch protection。

**C. 最小故障测试设计（XCON 原 ID，非新增测试标准）。** 对 read unit/observation/correction/guard release 的真实事务分别在写入前、中间、commit 后响应前设置 barrier；正常事务必须成功，故障时断言原子前/后状态与 durable receipt，不能把全部拒绝或取消当安全通过。强制两个主体、两个 source instance；丢 wake、迟到 B1/D9、真实 ABA、负谓词新增、重启同 DB，比较独立全量 current view 与逐 occurrence/processed obligations，不仅比较最终日期。H3 真正 Windows 文件系统/SQLite 版本/WAL、恢复和单 owner 另证，进程 kill 不是断电。授权负例至少覆盖实际 sink 之前、跨 IPC queue 中、重连后旧 incarnation、source revoke/knowledge quarantine 各自顺序；记录 known-at/gate-close/durable ACK/actual handoff，证明 J03 所需共同排序或阻断对应敏感交付，不能用 mock host acceptance 冒充模型历史路由。H4 依 ED06 在获准隔离环境验证越界文件/网络/凭据/进程/IPC 尝试，不在真实企业数据上测试攻击；未证 R3 禁止。mutation/sabotage 检测仅在 test branch 可逆局部验证：去掉 fence 检查、跳过 dirty 检验、删一次 journal/receipt、使隐藏字段参与计数、seen 吞新 occurrence，应至少有对应原 oracle 明确失败；不部署变异实现，不以变异测试工具/百分比作为额外发布条件。

**D. H1–5 责任与分支判定（J04 轨，不替代 §12 原探针）。**

| 探针 | 轨 / 主要证据 | 失败出口 |
| --- | --- | --- |
| H1 native host | X：真实 DSH 版本、插件双端构建、启动/卸载/重载、UI/会话定位 | 原生缺能力合法降级；必要 FR 未满足 blocked |
| H2 authorization delivery | X/K：真实 caller/route/retention、当前授权、撤权与不可逆交付排序 | 不证即阻断敏感交付；如影响核心产品，GOV003 复审拓扑 |
| H3 runtime / storage | K/B：实际 Node/SQLite 版本/WAL 修复、单 writer、事务/撤权/guard/receipt 恢复、实际 Windows/IPC | 驱动/拓扑候选复审；不靠旧库或双 writer 放宽 |
| H4 artifact/executor | B/K：exact SDK ABI/制品批准、实际 Windows 最小权限与离线闭包/隔离 | 未证 R3 blocked；已审可信 R2 依明确原信任授权，不冒称沙箱 |
| H5 experience/load | X/B/K：P2 原 fixture 500/498 与复杂深层，真实宿主 Agent 持续输出、采集/感知并行、长时资源、物理手势 | 比较旧/新、定位算法/渲染/资源瓶颈，必要调整结构；不缩减产品能力或吞事件 |

H1–5 可提前独立探针，不等待全部领域完工；实际版本、预算、授权、测量阈值待实施确认。H5 Render Lab 只用于选型，比较 DOM/SVG/Motion 与 PixiJS（Canvas2D 对照），不批准 renderer，不把 benchmark 当 P2 全部通过；同一 fixture/真实操作/环境、正常/reduced motion、冷/热及重复试验，保存原始帧/长任务/CPU/RSS/IO/队列与端到端延迟分布；具体可接受阈值基于旧原型和可感知目标由用户确认。Q04 Chrome119 专项取消不取消实际现代宿主与 Windows 物理触控板。

**E. 原 FR/EP 完整追溯索引（不新增判据）。**

| FR | 原权威与主要验证入口 | 适用 EP / 工作轨 |
| --- | --- | --- |
| FR01 | rc.2/schema/SEM + P2 全 37 ID，授权投影及兼容正负例 | EP02/07；K/B/X |
| FR02 | SEM/C08 身份、跨平台关系/歧义/隔离、XCON04/05/25 | EP01/02；K/B |
| FR03 | ED05、原 SIM03、HTTP/分页/cursor/原子提交、XCON01/02/07/09 | EP01/02；K/B |
| FR04 | 原 SIM04 异构规则/局部覆盖/复用和升级，真实公共产品对照 | EP01；B |
| FR05 | 原 #10 ED04 封存独立 oracle、exact artifact，不受迁移影响 | EP03；原独立轨 |
| FR06 | ED06/Integration、安装、最小权限、升级/回滚、XCON13/17/18/23 | EP05；K/B |
| FR07 | ED07/Evolution、XCON11–20、核实/纠偏/反馈/重新验证 | EP08；K/B |
| FR08 | C08/T05/CTX，XCON06/12/16/21/25/29，H2/3/4 实际权限安全 | EP04/05/06；K/B/X |
| FR09 | CTX/PER，XCON08/09/25–30，UI关闭、合法查询/定位/订阅/证据 | EP02/06/07；K/B/X |
| FR10 | CTX01–06、H1/H2，真实 DSH 关联/上下文/活动/双向定位 | EP04/07；X/B/K |
| FR11 | ED05/PER、H3/H5、XCON03/07/17/24/28、资源/恢复/多源 | EP04/06；K/B/X |
| FR12 | 原正式门槛，至少一个授权真实企业场景，另获访问授权 | M4/EP 不是替代；全轨 |
| FR13 | 原 P2 D/T/N/A/I/P/Q 37 ID 全量，真实宿主及物理触控板、H5 | EP07；X/B/K |

EP01–08 仍以产品路线逐行权威为准；EP01 至少三个不同业务特征真实公共平台，EP02 跨平台需求→开发→构建/部署、EP03 #10 盲测、EP04 真宿主和获准浏览器、EP05 制品控制、EP06 个人授权/可靠性、EP07 最小真实 Atlas/Agent、EP08 反馈与独立复验。不能以 FR 或 EP 索引取代执行；旧 #17–20/#24–26 引用仅能力追溯。原 S/G/SIM 及 PER/CTX 各 ID 继续由各 owner 维护，不复制全部测试表。

**F. 本轮证据与阻塞。** 实际读取原 P2 37 行，并用 JS 校验候选逐项映射 ID 与原始顺序完全一致（37/37，静态集合校验非业务测试）；XCON 分组 01–30/FR01–13/EP01–08/H1–5 索引覆盖不意味着 Pass。#10 仍原公开 A 首轮 Fail/Blocked，A-v2/B 未见独立通过；#11–14 Deferred；#17–20/#24–26 not_planned；#5 未授权真实读取。本轮未运行 repo tests、真实 DSH/Windows/SQLite/浏览器、性能、Mermaid 渲染或独立 Agent 验证。未批准重大替代 P2 判据、J02/J03/J04 候选及技术选型；最终 TD06 设计证据增强，TD07/08 与其他 TD 最终判定进入 J06，仍需用户确认，完整历史图表/链接和接手审查尚开放。无代码、任务、发布、授权或原 oracle 改动。

**J05 交付中的设计偏差及反馈处置（Accepted，2026-12-10）。** 交付 PR 按适用性链接设计反例/差异、等级、基准、证据、处置、受影响验收与剩余阻塞；无相关反馈可注明无，不新增每项 ADR 或独立报告。独立审核不得因理论已退出而忽视工程反例，也不能仅因测试通过接受未经批准的重大契约改变。采纳修订后对受影响原独立预期、兼容迁移、回退及验收做有证据的差分复核，保留原失败与历史结果；未证实部分不得冒称通过。不新增 FR/P2 或 #10 验收门槛。

#### 6.7.5 独立审核前的成果入口及初步 T-DoD 自查

[J06](README.md#j06) 为现行软件设计统一入口；下列是原章节定位说明：§11–13 SW 总体、技术选型、物理包及 DAG；§14–22 DD01–09（含 §21 纠偏、§22 开放空间/Atlas；模型画像与产品 Skill 细节定位各原章节）；§13.6.5 DD10 跨契约及 30 项 XCON；§13.6.6 DD11 M0–4；§13.6.7 DD12。本索引不替代 [文档导航](../../README.md)、[领域权威](../../README.md#2-理论专项)、[FR](../../FIRST-RELEASE-GATES.md)、[EP/产品路线](../../PRODUCT-ROADMAP.md)、[AGENTS](../../../AGENTS.md)、[TRANSITION](../../TRANSITION.md) 和 Issue。已确认/Reviewed/Proposed 与 Research 依各段明确状态；旧建议/后续描述不能覆盖 §13.6.6 用户确认的骨架先行方向。原图、样例和证据不删除。文件中的历史过程仍待独立审核后的资产收敛，不能把整份 research 当冻结规范。

| TD | 自查状态（非最终 Pass） | 已有证据 / 审核退出条件 |
| --- | --- | --- |
| 01 | Open | 产品路线、FR、§11–13 目标；独立核对当前切片与第一大版本后续边界 |
| 02 | Open | §13/14–22 责任、依赖及运行图；验证是否有更合理目标结构/重复权威/宿主假设 |
| 03 | Open | DD01–10 端口、DTO、XCON、原契约；逐接口查明是否足以编译、联调及兼容，真实 SDK ABI/host 路由待实证 |
| 04 | Open | DD01–10 时序、状态、故障及 §6.7.3；独立检验撤权、事务、时钟、恢复与资源约束 |
| 05 | Open | R-101、XCON、异构 fixture 与源码研究；从外部项目独立寻找更强反例/替代结构 |
| 06 | Open | DD12 与原 oracle、H/FR/P2/EP 索引；核查是否可执行、是否能发现错误、测试证据与预期分离 |
| 07 | Open | §13.6.6 未决/依赖；逐个划分必须设计决策、可逆实现、技术 probe、后续范围；用户确认重大修订 |
| 08 | Open | 本入口、真实 Issue/验收及固定提交；新会话不依赖聊天的独立接手演练、有效资产去重/引用/图检查及用户确认 |

开放实证明确 owner 和退出：H1/H2 由 J04 X/K 工作轨（#23/#16/#2，原 #24–26 仅历史追溯）证实实际宿主版本、可信身份与 UI-only/history 路径，失败阻断不合法交付；H3 由 Data/Transaction/Reactive 共享骨架及 #13/14 相关任务验证 SQLite/Windows/WAL、事务线性化、故障恢复与资源，失败触发拓扑复审；H4 由 Adapter/Integration #10/11 证实 exact ABI/制品隔离，未证不得执行；H5 由 J04 X/B/K 工作轨（#16/#23/#2，#14 暂缓）验证 P2/并发真实性能；公开平台 #5/EP01–02 与企业 FR12 需独立获准；#10 盲测由独立域完成。具体 DDL/局部实现由工程在明确约束中收敛，若实证可能改变共享权威/契约/权限，受影响任务不得 Ready，记录判定门槛与替代方案。以上不将历史 T02–04 的正式退出状态撤销；T01/T05/T06 正式状态仍按原入口及 GOV-002。

#### 6.7.5.1 Phase II-B 联合审计交接（J01–05，2026-12-09；Review-ready / 联合退出 Open）

基准 `7827bc15589c6288d2aac83dcb4c17dd1a7b1209`；独立审计起点 `7783cbf483c44883219b50fb665f285f524cdc96`。用户继续推进至 J05，本次归档完整审计结果供总体审计复核，不代替重大决策确认、正式 Theory Complete、Task Ready 或工程验收。四领域保留现有所有权和纵向领域模块化方向；当前范围 Connected Perception，不将第一大版本后续任务工作台/系统级 Adapter/动态工作流/执行排除出长期路线，不提前实现。其他宿主及多企业产品观察后置 V2，安全隔离负例仍保留。rc.2 当前候选基准及 C08、Atlas、FR/P2/EP 不变。

**唯一阅读路径**：§18.0 AR01–08（DD05）；§21 IE-A01–07（DD08）；§17.0 BC-A01–07（DD04）；§19.0 PE-A01–08（DD06）。复用原详细设计及所有者 T01/SEM、T02/ED/C08、T03/PER、T04/CTX、T05/T06；§13.6.5 XCON01–30 负责跨契约，§13.6.6 M0–4 负责建设，§13.6.7 负责独立验证与退出。J01–04 结论如下是联合接缝与缺口索引，而非第二套契约。

| 联合审查 | 结论及权威落点 |
| --- | --- |
| J01 所有权 | 源系统是真实业务权威；Integration 拥有版本化知识、制品及实例治理，Runtime 拥有读单元/覆盖/水位，Data 拥有正式身份/解析/事实/occurrence 与提交，Authorization/Control 按 C08 可信栅栏，Context 拥有获准读取，Perception 拥有个人策略/派生/观察/交付，Binding 拥有任务范围及归因。共库原子事务不改变 owner。KnowledgeGuard 只一份，由现有可信 Control 协调、DD08 提供核实/影响/纠偏证据；最终物理归属与线性化在 DD10/02/08 核对。 |
| J02 工程契约 | C08 的 ReadUnitKey 包含 instance 或已证等价实例，ED05 旧示意不得造成水位共享；Proposal→ValidatedReadUnit 为可信验证边界，不是两套提交 API。DD01/03 的 material/resolution basis（含负谓词）与 dirty generation 同时校验；授权合格的同 attempt/digest receipt 查询在新写 CAS 之前；未知 outcome 不假成功。Context/Perception 组合须证明相关基准相容，否则首选当前事实+派生待更新；旧完整基线仅仍获准且未被 guard 时可标 stale。各类 receipt 分义，hint accepted 不清完整事实义务，seen 不解除风险。 |
| J03 业务闭环 | ED02-A 公开 REQ-031 审查样例及 R-101/REQ-050 纵向公开 fixture；企业一次建设、成员独立授权与启用，partial 仅批准独立能力，首次基线不伪实时；需求改期、DEP-7 重试/恢复、角色时间影响、固定 Agent scope、反馈纠偏贯穿原 oracle。#10 实际失败说明编译/HTTP 不等于业务正确，不降低独立验证。 |
| J04 工程依赖 | 复用 DD11 已确认骨架先行；先 M0 保护基准、M1 可执行骨架，再 M2 真实合成 HTTP/原子提交/授权读取及 M3 纵向扩展，M4 真实接入。A 共享内核与装配、B Runtime/Integration、C Context/PER（协调 Host/Presentation）为 2–3 人组织候选，可兼任；共享 schema/SDK/lock/exports/迁移/装配统一协调，局部领域自主。实际 Issue/PR、权限及独立验收是合流前置，不分配人、不创建任务。 |

```mermaid
flowchart TD
 S[Enterprise source] --> R[DD05 approved acquisition and mapping]
 I[DD08 approved profile / rules / artifact] --> R
 A[DD02 trusted caller / fence / C08 guard] --> R
 R --> T[DD01 validated atomic commit]
 T --> J[DD03 durable journal and dependency invalidation]
 T --> C[DD04 authorized read core]
 C --> P[DD06 deterministic evaluation]
 J --> P
 P --> O[Committed derived observation / intent]
 C --> F[Consumer composition]
 O --> F
 A --> F
 F --> W[Atlas / permitted DSH consumption]
 P -.idempotent freshness intent.-> R
 P -.verified knowledge gap candidate.-> I
 C -.verified knowledge gap candidate.-> I
 I --> G[Trusted guard / activation / correction]
 G --> T
```

图是数据/控制/反馈协作，不是 import DAG。Context core 不调用 PER 实现；消费装配只读已提交派生投影，不在查询中递归求值。DD08 定义已批准门槛，DD04 读取获准证据，DD06 计算影响；不另立 DSL。有限 AND/OR、适用性、未知处理、时间/目标/版本证据见 §19.0；须在 DD10 核定由现有 Descriptor/RuleBundle 承接的精确有限结构及版本兼容、隐藏依赖无泄漏反例，禁止工程方各自定义。来源事实、提交 journal、个人观察三个记录族独立，不引入 event sourcing 或第二队列。已核实知识错误先阻断受影响旧执行/读取/交付，D2 安装不等修复；当前基准纠偏不覆盖后来真实业务变化，guard release 及 case closure 需对应范围的实际独立证据。正常业务零常规模型调用，反馈不自激、不扩大授权。

**总体审计必须收敛的事项（非新协议/门槛）**：

| 类型 | 具体事项 / owner | 出口及失败边界 |
| --- | --- | --- |
| Design Gap | 企业门槛定义与求值的精确私有契约，DD08/06/04 | 批准语义引用、适用目标、有限必要/替代条件、版本/时间/证据、未知/隐藏处理；现有 TS SDK 复用，原 PER004/XCON 反例；未核实门槛不作确定性阻塞 |
| Design Gap | 统一可信入口/事务参与者、ReadUnitKey、VerifiedInputBasis、journal/due/progress、派生组合与回执，DD01–06/10 | 选择唯一 owner/ABI、共享 DAG 与可执行正常/负例；不复制契约或以 TS brand 代替信任；旧提交/空查询/迟到 receipt 不越权或丢义务 |
| Architecture Risk / Probe | C08 Guard/Authorization/Transaction 同线性化与可靠恢复；DSH 管理的可信进程及 R1/R2/R3 执行边界，DD01/02/05/08 | H3/H4 验证 Windows/SQLite/IPC/凭据/隔离；无证 R3 blocked，R2 仅精确审核且显式信任，不声称普通子进程/worker/Node Permission 为恶意代码沙箱；若信任要求不满足返回 GOV003 拓扑复审 |
| Architecture Risk / Probe | DSH native caller/turn/step、实际目的地/retention/handoff/receipt，DD02/04/07/09 | H1/H2，D1 显式获准工具优先，D2/D3 仅实证安全后启用；无证敏感路径 blocked，合法本地视图仍可用，不接管宿主历史或唤醒 Agent |
| Probe Required | #10 精确制品及 SDK ABI，DD05/08；跨平台真实关系、运行/性能/恢复，DD01–09 | ED04/FR05 独立验收；H3–5、RT16、FR11、原 P2、EP01–08；没有独立证据不可视为通过，不需为局部 DDL/数据结构/函数命名重开理论 |
| Decision required | SW/骨架具体实施范围、共享集成、重大安全/兼容取舍与任务授权，用户/总体审计 | DD10–12 联审、明确批准、独立接手演练、原权威资产一致性/图源与引用检查；不等于所有运行探针先通过，实证可能推翻重大结构时保持对应范围 Open |

#10 公开证据复核：Runner 封存启动门禁 [7476503418](https://github.com/LordVenatagon/dsh-worknerve/issues/10#issuecomment-7476503418)；A 首版 2026-12-08 正式 [7509335989](https://github.com/LordVenatagon/dsh-worknerve/issues/10#issuecomment-7509335989) 因重开事件缺合法需求/审计记录绑定而失败（14 次授权 HTTP，0 Snapshot，work.read Fail、schedule.read Blocked）；[7509337539](https://github.com/LordVenatagon/dsh-worknerve/issues/10#issuecomment-7509337539) 修订 A 与 B 已交付，无后续通过回执。PR21 draft head 8ed5a04f1d173034c02c8f3a303f432e0eaeee62。只引用公开证据，不接触隐藏 oracle/改变 SDK freeze 或批准。J03 为桌面推演，非新实测。

**Phase II-B T-DoD 交接判定**（不是全部 SW 或原理论专项的正式退出）：

| TD | 判定 | 证据/缺口 |
| --- | --- | --- |
| 01 | Pass 静态 | 产品路线、四 DD 范围与非目标、第一大版本分层 |
| 02 | Open | 领域职责和业务闭环已审；与 Phase II-A、DD07/09、SW 运行拓扑/guard/依赖待最终联合确认 |
| 03 | Open | 复用 ED/C08/PER/CTX 和 XCON；有限门槛、统一私有 ABI、可信入口/基准/外发接缝待收敛 |
| 04 | Pass 静态 | ED/CTX/PER 状态机、原子组、时序、错误、恢复及 J02/J03 反例；不等运行验证 |
| 05 | Pass 静态 | 原 R-101/REQ-050、ED02-A、源研究及公开 #10 失败；不替代源码/真实场景实证 |
| 06 | Pass 验收设计 | 原 ED/INS/GEN/RT/PKG、90 PER、63 CTX、30 XCON、FR/P2/EP/H1–5 独立预期；没有新测试通过声明 |
| 07 | Open | 收敛方向与明确处理路径已归档，重大候选、工程安全与最终架构待用户批准 |
| 08 | Open | 已有仓库单一入口、固定版本/任务追溯；总体一致性、完整图渲染/链接核查及独立接手演练未完成 |

T02/T03/T04 原 Theory Complete 不变；T05/T06 Accepted logic、正式退出仍 Open，T01 依原治理状态。四个 DD 均保留联合 Open。Phase II-B 审计分析及候选交接结束，可供总体审计接手，不宣称 GOV-002 正式完成。无新增专项或自动唤醒其他会话。下一步由总体审计在最新 main 合并 Phase II-A/II-B/DD07/09 证据，收敛 DD10 接缝，DD11/12 验收和任务治理，提交用户明确确认，再按既有授权开展安全可行切片。

**任务池现行状态说明（2026-12-09）**：复查全部 Issue，#3/4/9 closed/completed，#10 In Progress，#11–14/#28/#29 Deferred，#17–20/#24–26 closed/not_planned（取消旧任务划分，不是完成；不得复活），#2/#8/#16/#23 开放需求，#5 真实源只读另行授权。PR21 draft、PR27 开放。本文 §13.6.6–7 及各 DD 中旧任务编号/依赖表仅保留能力/历史验收追溯，以现行 Issue 为任务权威，不得按旧表开工。统一骨架候选归 #2，关联 #8/#16/#23，需总体审计后查重及独立授权。未新增 Issue、改状态、分配人员、修改代码/协议/发布门槛；未执行真实运行、CI、图渲染、独立 Agent 或安全/负载试验。主要入口及现行候选记录已核对，未做全部历史链接和图的逐项验证。

#### 6.7.5.2 Phase III J01 权威合流登记（2026-12-09；部分核验，Open）

实际 main 启动 HEAD 为 `3772de15a5a07a02728c3467e6153f81332f502c`，相对 `7783cbf483c44883219b50fb665f285f524cdc96` ahead 10 / behind 0，仅本研究文件变化（+596/-15）。依 GOV-002/003，DD01–08 独立审计候选保留原章节状态，不批量升级为正式领域契约：§14 Data、§15 Authorization、§16 Reactive、§17.0 Context、§18.0 Runtime、§19.0 Perception、§20 Host、§21 Integration；§22.0 接手 DD09 最新用户确认及候选，正式产品替代原则归 PRODUCT-ROADMAP，P2 验收映射归 FR，历史 baseline 不改。T02/03/04 原 Theory Complete 不撤销；T01 方向、T05/06 逻辑与正式退出状态依领域入口。共享语义及 C08 仍由原所有者维护，候选不能覆盖正式业务语义。

任务实际状态复核：#17–20/#24–26 均 closed/not_planned，#3/4/9 closed/completed，#10 open/in-progress（独立验收原封存、SDK、oracle、权限、任务不变；A 首版失败，A-v2/B 已交付，未见独立通过），#11–14/#28/#29 仍 open，以 Issue 的实际前置及授权为准，#5 真实接入另行授权，#2/#8/#16/#23 需求保持，PR21/27 open。旧任务编号仅历史/能力追溯，H1/H2、H5 等 owner 不再绑定被取消任务，须在 J04 按骨架与合流条件提出新的建设方案，另行批准前不创建或恢复任务。不得因 #27 历史议题使用 GOV-003 名称覆盖现行治理文档中已 Accepted 的 GOV-003 结构性复审原则。

后续 J02/03 必须解决 §6.7.5.1 的共享可信入口、权威/guard、事务、版本基准、门槛私有契约和实际宿主交付，J04/05 核对骨架、技术实证及独立验收。J01 本轮只是归档明确产品决定及 DD09 候选、核对目录和任务状态；DD09 R1–6 原完整逐轮图表及全部历史链接未核实，完整领域契约逐项及图渲染、独立 Agent、生产运行均未完成。当前不标记总体 Theory Complete、Task Ready 或验收，不启动工程。

#### 6.7.6 历史独立审计启动说明（已由 Phase III J06 接续；保留历史）

历史资料：历史独立审计启动要求及原记录以固定版本保留，现行退出见 J06。原完整段落、图源、示例及依据见[固定版本](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/ENGINEERING.md#676-历史独立审计启动说明已由-phase-iii-j06-接续保留历史)；不作为当前并行实施方案。

