# WorkNerve — 总体结构、技术基线与跨域契约（SW-01–05 / DD-10）

[统一软件设计 / J06](README.md#j06) · [项目导航](../../README.md) · [完整讨论与原始图表](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/STRUCTURE.md)

**现行阅读版 · 2026-12-10。** [J06 §5](README.md#j06) 的 F1–F5 已整体批准；下文原审计日期、Proposed/候选标题及图源保留以兼容原引用和追溯。它们不再表示 F1–F5 待批准，也不将原明确待实证、待详细设计或未来范围升格为已实现/已授权。具体决策边界与退出以 [J06](README.md#j06) 为准。

 本卷负责总体软件结构、技术基线、包与域依赖以及跨域事务和消费契约。实施时以 §13 纵向领域模块化方案 B 为已确认方向，J02 为已批准的拓扑及内部机制收敛原则，J03 为已批准的跨域行为契约，§12 为现行技术选型。较早 SW01 为总体逻辑职责，不用于推翻 §13/J02。已确认 Node26 LTS 优先、node:sqlite、pnpm catalog 和 M1 轻量 Nx；Effect stable core 优先验证、窄 typed repository、独立可信进程优先验证方向已按 F1 确认，具体选型仍按 H/DP 处理。具体接口示意不冻结公共 ABI。

**直接阅读路径：** 总体职责 §11 → 技术与实证 §12 → 包/运行/依赖 §13 → J02 → J03 §6.5.4；XCON01–30 详 §6.5.1–4。

**状态规则：** 本卷是相应详细设计唯一正文；现行已确认约束、审阅候选与待实证能力须区分。原领域权威、J06 的批准状态及 FR/P2/EP 优先。文档重整不构成 Theory Complete、Task Ready 或工程授权；原讨论中的基准、评审过程及历史替代方案以固定版本追溯。
## 总体结构与联合契约

本部分承接 J06 的设计方向及开放项：§11 为早期总体综合，§12 为技术基线，§13 为确认的纵向软件组织及联合接口细化。§13.6.6–7（DD-11/12）已移至领域详细设计之后的工程建设部分，保留编号；J06 已提升为本文件首要审阅入口。§11 的早期候选以明确标记的后续修订和 J06 状态为准。

## 11. SW-01 总体软件架构 1.0（Convergence / Proposed，2026-12-08）

基准 519e0c80e8d8eb971e5854571975e8cc37ac313e。从源码探索进入综合收敛，以 TD-01/02/07 为本轮目标，TD-03/04/05/06/08 在 SW-02–05 及后续详细设计继续核实，不宣称 Theory Complete。已确认输入：[产品路线](../../PRODUCT-ROADMAP.md) 第一大版本完整闭环及 Connected Perception 优先切片、DSH-native 策略、§10 TypeScript 优先与 Rust 按需、Atlas 4.5.6、rc.2、FR/P2/EP、[SEM](../../BUSINESS-SEMANTICS.md)、[C01–08](../../adapter/T02-INTEGRATION-CONTRACT.md)、[PER](../../PERCEPTION-ARCHITECTURE.md)、[CTX](../../BUSINESS-CONTEXT.md)、[T05](../../INTEGRATION-LIFECYCLE.md)、[T06](../../INTELLIGENT-EVOLUTION.md)。T02–04 的领域权威不重开；T01/T05/T06 正式退出仍 Open。本节是统一软件架构首选候选的入口，优先于 §1–10 中未确认的探索候选；来源证据与细节图原样保留，待确认后按 §8.7 整理现行正式设计与历史研究，而非制造平行权威。未修改工程、任务或发布基准。

### 总体架构及首选

采用领域模块化内核、响应式业务计算、受控开放能力与 DSH 原生装配。不是微服务集合、全量 event sourcing、全部模块插件化、全局事件总线或所有领域都依赖 DSH。五组软件职责与宿主/扩展边界如下，承接原七层产品逻辑（不是替代七层、调用链或部署图）：

```mermaid
flowchart TD
 subgraph EX[Experience]
 AT[Atlas / Observation Engine]
 TW[Task Workspace - later]
 CV[Conversation components]
 PM[Professional modules / global surfaces]
 end
 subgraph OC[Open Capabilities]
 CR[Context / Perception read and subscribe]
 AL[Association / Locator]
 PR[Presentation registry and surface adapters]
 AC[Action API - later]
 end
 subgraph BD[Business Domains]
 CX[Business Context]
 PE[Perception]
 IN[Integration / asset governance]
 AR[Adapter Runtime]
 AB[Agent Binding / attribution]
 EV[Evolution / Builder feedback]
 SK[System Knowledge - later]
 TP[Task Planning - later]
 WF[Workflow Control - later]
 AV[Action / Verification - later]
 end
 subgraph CO[Core]
 DK[Data Kernel]
 RK[Reactive Kernel]
 AU[Authorization]
 PT[Protocol]
 end
 subgraph IF[Infrastructure]
 DB[SQLite / owned storage]
 SC[Clock / scheduler / worker]
 TR[Transport / credentials backend / diagnostics]
 end
 EX <--> OC
 OC <--> BD
 BD --> CO
 CO --> IF
 DSH[DSH native host / composition / execution] -.mount / bridge / compose.-> EX
 DSH -.trusted host adapters.-> BD
 DSH -.platform services.-> IF
 EXT[Enterprise Adapter / approved SDK] --> AR
 MOD[Approved professional UI module] --> OC
 KA[Versioned knowledge assets] --> IN
```

此图是职责与协作示意，CO→IF 是运行时依赖实现而非 core import infrastructure；具体代码依赖必须从 adapter 实现指向领域定义的窄 port。EX→OC 可由模块通过进程内门面或已授权宿主 RPC 完成；并非要求所有内部调用经过统一 gateway/service locator。PR 属开放呈现能力，渲染与具体宿主贡献留客户端；CR 与 AL 分别委托已有权威，不另存事实。Protocol 是共享语言中立契约，不是一个运行时服务。

### 领域责任与权威归属

| 逻辑单元 | 唯一职责 / 权威 | 明确不拥有 |
| --- | --- | --- |
| Protocol | 现行 rc.2 与 SEM 稳定语义、类型与兼容校验 | 运行时状态、权限、平台实现 |
| Data Kernel / Canonical | 稳定身份、来源 assertions、权威 resolution、正式关系、证据、事件；可信原子事务与内部 change journal | 源外真实业务权威、个人偏好、Agent 执行状态 |
| Authorization / Control | T05/C08 可信身份、资源授权必要条件、grant/epoch/guard、受限 scope 签发和失效协调 | 源系统 ACL 本身、业务关系授权继承 |
| Integration | 制品、版本、实例、来源绑定、批准、生命周期、凭据引用与共享资产治理 | 业务事实解析及 Mapper 实现 |
| Adapter Runtime | 获准读单元调度、Connector/Mapper 受控执行、验证和提交协调；checkpoint/coverage/receipt 的领域所有权 | 自授权限、模型推理、个人提醒、独立事实库 |
| Reactive Kernel | 通用确定性依赖索引、批次、取消、时钟阈值、重算机制；派生计算状态可重建 | 风险语义、规则批准、对外订阅权威 |
| Business Context | 授权查询、关系/证据遍历、Snapshot/Delta 与消费版本、上下文预算和受限交付准备 | 事实解析、个人感知策略、模型发送许可的最终宿主核实 |
| Perception | PER 相关性、信号、时序影响、attention/seen/intent/receipt；个人观察策略 | 真实企业事实、源水位、全局通知权限 |
| Agent Binding | CTX 绑定、工作范围、固定执行归因、可证活动/结果引用与双向定位 | DSH 会话执行权威、业务完成判定 |
| Evolution | T06 反馈分类、复验与路由；Builder/ED07 候选制品及治理流程；领域分别批准和生效 | 独立统一记忆库、运行时自主改变语义/权限/个人规则 |
| Open Capability Facades / Presentation | 授权消费入口、UI 贡献和跨 surface 路由；客户端呈现状态 | 第二业务内核、全权 SDK、任意 HTML/JS 执行 |
| Observation / Atlas | 观察空间、导航、镜头、手势、布局、可见窗口和 UI 状态 | 事实、风险、权限判断、事件身份 |

Authorization 与 Integration 是不同职责但不必拆包；授权分区/guard/generation 的实际存储和更新遵 C08，避免重复栅栏。Data Kernel 提供共享事务协调，不成为 Runtime checkpoint、Perception receipt、Agent Binding、Integration asset 或未来系统知识的所有者；共库原子事务可以跨领域记录，但只能经各自权威的窄契约组织。Credential Broker 是可信授权读端口/控制机制，底层凭据 backend 为基础设施，不将秘密存入事实。未来 System Knowledge 管理系统资产及工程知识；Task Planning 管理本地业务计划及版本；Workflow Control 管理计划步骤及执行调度语义；Action/Verification 管理操作审批、独立核验及业务证据，复用 DSH 实际执行而非重建 AgentLoop。未来领域名字及范围只是逻辑接缝，尚无具体契约或空包建设授权。

### 两条主要运行链及一个反馈闭环

```mermaid
flowchart LR
 S[Enterprise source] --> R[Approved read / Adapter Runtime]
 I[Integration and Authorization] --> R
 R -->|validated read unit| T[Trusted atomic commit]
 T --> K[Canonical facts and durable changes]
 K --> C[Authorized Business Context]
 C --> P[Perception / Reactive evaluation]
 P --> U[Open Capability / presentation]
 C --> U
 U --> W[Atlas / professional / session UI]
 C --> G[Host bridge / permitted Agent context]
 G --> D[DSH session and execution]
 D -->|verified activity / evidence| B[Binding / Attribution]
 B -->|trusted local evidence, not external status| C
 P --> F[Feedback candidates]
 B --> F
 F --> E[Evolution routing / review]
 E -->|approved asset release| I
 E -->|approved personal policy| P
```

运行反馈可以循环，代码依赖不得循环：evolution 通过领域操作门面协调，不使 Perception 或 Canonical import Builder；Perception 输入为 Context 的授权视图，Context 不 import Perception，合并感知与事实的消费者 facade 位于应用装配层。Binding 通过可信关系/证据端口提交其自有记录，Context 通过窄授权读端口消费，不互相引用实现。Adapter Runtime 只接受 SDK/Control/commit 等窄端口，Adapter 本身仅 SDK+已审依赖。实际 HostBridge 负责真实宿主身份、执行锚点、实际目的地与交付，不把 DSH 私有类型传入领域。模型/Agent 是消费者与获准建议者，不是提交事实或批准规则的权威。

同一完整第一大版本后续：Context + System Knowledge → Task Planning → approved Workflow/Action → DSH execution → verification → evidence/Perception；正式业务源变更仍由合法事实采集确认。系统知识、工作计划、执行过程及正式业务事实互相引用，不共享一个通用 status 或生命周期。UI 表单提交走未来独立 Action 操作，不允许通过 read API 或展示副作用执行。无未来模块时首个 Connected Perception 路径独立运行。

### SW-01 结构性验收候选与后续

统一合成 REQ-050：企业需求源、开发平台、测试部署源获准同步；Runtime 验证并提交事实、证据、checkpoint 和事件，Context 构建授权视图，Perception 更新相应人的影响；Atlas 原位变化、会话组件可独立获准读取，Agent 读取仍需另行外发许可；关联会话产生可证 MR/test evidence，经 Binding/Context 回流，不凭 Agent 成功改正式需求；发现语义错误经 Evolution 分流、复验、批准、Runtime 安全版本切换；个人已读不改变风险。要求：撤权同时封闭在途 commit、订阅、缓存、外发与呈现；源 A 停用不停止 B；UI 关闭不影响宿主允许的后台；没有 Atlas 的 Context 可用；重启按 durable receipt/合法基线恢复；新增专业模块不直接修改内核内部或扩大权限；替换局部 TS 计算为 Rust 不改变协议/权威；未来任务工作流不成为当前感知的依赖。所有预期沿原 T02–04/FR/P2/EP，非新增发布门槛，未运行测试。

首选模块化单体式业务内核与独立装配（不是必须单进程）；SQLite、pnpm workspace、框架、worker/sidecar 的具体取舍留 SW-03/05；不开通公网中心服务、其他宿主兼容或多企业 UI。下一步 SW-02 把逻辑职责映射为有限代码模块、确定公开入口、依赖 DAG、所有权和组合根；SW-03 运行拓扑/资源/事务与故障；SW-04 开放 API/SDK/UI contribution 安全边界；SW-05 技术栈与 package 划分，随后实际目录及详细接口/状态/业务调用链/验收。所有 SW-01 具体分组为待用户确认设计候选，不能视为工程 Ready。

### 总体架构快速收敛方式（Proposed，2026-12-08）

历史资料：早期设计推进方法由 GOV-002/003 和现行 J06/J04 承接。原完整段落、图源、示例及依据见[固定版本](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/STRUCTURE.md#总体架构快速收敛方式proposed2026-12-08)；不作为当前并行实施方案。

## 12. 综合技术栈收敛（SW-02/03/04/05 的共同输入，Proposed，2026-12-08）

基准 021de6292907fbd3c5b013607684c1bb32360ff3；遵 §11 快速收敛方式、GOV-002 §8.3/8.7、已确认 DSH-native/TS-first/Rust 按需，以及 SEM/C08/PER/CTX/T05/T06。数据库产品、驱动和物理 schema 不在本轮锁定（§6 关系型事务、类型化关系网络、原子事实与水位/receipt 语义仍为首选结构候选）；不为每个库单独开专项。以下是经核心反向审查修订的首选组合、决策级别、验证与替代条件；替代原生 TS 全部承担异步运行机制的初始候选（历史版本 c00ae9ca5dbc41ebeef69b73b8fd88d0b94ecda6），不是已安装依赖、正式工程授权或实测结论。当前重点 Connected Perception；同一第一大版本后续系统知识/任务/Workflow/Action 保留接缝，不提前建设。


### 现行技术基线收敛

**工程落地更新（2026-12-19）**  根目录和浏览器检查统一使用 catalog 中的 `typescript` 6.0.3。Nx 24.1.1 的 TypeScript peer 范围为 `^5.8.0 || ^6.0.0`。两套检查共用同一版本，取消原先专为检查引入的 7.0.2 别名，构建仍用 esbuild。后续升级在同一分支验证工具链兼容性、检查耗时和 CI。下文 12 月 9 日的版本记录保留为原决策背景。

NextGen 由 SQLite 连接所有者在启动时锁定并校验迁移历史。历史必须是当前计划的连续前缀，已执行步骤的名称和修订标识保持不变。新增步骤在同一事务中执行并登记，失败回滚后停止打开，修复后可重试。只对旧库缺失的可选正文投影建空表，不从别的版本复制文本。此机制仅覆盖当前合成工作区的增量兼容，不承担破坏性迁移。

**Phase III J06 技术决策补齐（2026-12-09；版本策略 Accepted，技术组合 Revised Proposed / 待确认）**：用户明确“版本的话使用新版本不要关心我本地现在版本的问题”，并质疑 Effect 等成熟技术被过度裁减。正式产品以当期正式稳定/长期支持、源码可审计的现代技术生态为目标，不受用户当前安装版 DSH/Node/browser、旧 SIM 工程编译器/锁文件限制；历史环境仅参考回归，不能决定目标技术栈。不等于自动升级每次最新、默认 beta/RC 或放弃实际目标宿主兼容、安全、依赖许可及发布门槛。正式实施前选定新目标版本并锁定发布制品与依赖闭包。依 GOV003，减少自研复杂度、整体可靠性、能力与长期维护优先于减少依赖数量；本轮修订取代 [此前原生优先候选](https://github.com/LordVenatagon/dsh-worknerve/blob/63e7739fbe78cfb0ee72316731771d0e8b1c3225/docs/research/SOFTWARE-ARCHITECTURE.md)，不将旧推荐及下文历史表作为并行权威。除用户明确版本策略外，Effect-first 及下列新选择仍为待审候选，不自动批准 F1–F5、安装、工程任务或修改 #10。

**A. 完整推荐技术基线（不是最少依赖表）**

| 技术 / 位置 | 推荐方案与具体承接 | 边界及采用状态 |
| --- | --- | --- |
| language / runtime | 当前正式 TypeScript stable、strict ESM；Node 26 LTS（官方 v26.14.0 已于 11-30 发布） | 目标新版本优先，精确补丁/类型/宿主制品核验后锁定；不沿用旧 TS5.9/Node24 作为产品上限 |
| workspace/build | 新版稳定 pnpm Workspace/Catalogs、轻量 Nx 开源核心、tsc、tsdown/Rolldown；Vite 独立 UI harness | 轻量 Nx 自 M1 引入（Accepted direction）；不替代 pnpm，不引入 Nx Cloud/Turborepo；真实 DSH loader/exports 与工具兼容实证后锁定版本 |
| host / composition | 最新合适正式 DSH + Cordis 管 native bridge、supervisor、顶层生命周期；WorkNerve 独立 composition root，Effect Layer / ManagedRuntime 管内部资源 | 两层明确所有权，不平行注册同一服务；领域/SDK DTO 不泄漏 Cordis/Effect |
| runtime core | **Effect 4 stable/LTS 优先采用验证**：Scope/acquireRelease、Fiber、Queue、Stream、Schedule、Clock、typed Error/Exit、Layer、ManagedRuntime、TestClock（核验 v4 稳定 API） | 承接常驻多源同步、取消、重试、背压、生命周期、资源关闭；无需自研通用队列/调度/DI；原生 Promise/AbortSignal 为边界及对照备选，非默认全面自研 |
| reactive business | WorkNerve durable journal + dependency/dirty/due/basis/receipt + Effect 执行机制 | 业务事实、版本、权限、正式 occurrence 仍独立；Effect queue 不可靠持久日志；不自研通用响应式框架 |
| incremental relational compute | §16.3 推荐：SQLite 授权索引查询 + 对象级纯 TS 重算，初始不引入 TanStack DB（Proposed）；仅实际重复 join/filter/aggregate 瓶颈时有界验证 | 1.0 仍 RC；可重建授权纯投影才是候选接缝，不作为事实/事务/授权/事件权威，不预装或建立第二数据库 |
| database | SQLite + node:sqlite（用户确认选型方向），typed repositories、真实 SQL、prepared statement/SQL migrations，single trusted writer | Node26 实际 SQLite source ID、安全/WAL/Win 实证；better-sqlite3 仅发现重大能力缺口后按 GOV003 复审的备选，不作为并行生产驱动 |
| typed SQL | §14.6.3 的本轮推荐：窄 typed repository + 已确认 node:sqlite，Effect 负责运行编排；Effect SQL 仅在可证显著净收益时采用（Proposed） | 不为统一框架引入 unstable 抽象，不默认 Kysely/ORM；同一可信事务/连接 owner；保留已有 Effect SQL 候选实证，不要求完整双实现 |
| data contract | 唯一 canonical rc.2 JSON Schema + Ajv；Effect Schema 可内部 DTO/decode/typed error | 不重复定义公开标准、变更冻结协议/#10 SDK；DP01 独立 oracle；单个可信转换边界 |
| policy | 类型化 TS scope/proof/fence/guard + C08/PER/CTX | OpenFGA/Cedar/OPA 只在真实复杂策略缺口时比较；不能替代真实 ACL/交付边界 |
| state machines | 持久业务状态与 CAS 仍按 owner 设计；XState 稳定版用于复杂交互/制品/诊断流程的有界对照，非默认所有领域引入 | actor snapshot/内存状态不得替代 durable 事务；避免与 Effect 形成双生命周期/调度权威 |
| IPC | DSH supervisor + 独立可信 Node process，fork inherited IPC + versioned validated DTO，Node transport / Effect 封装异步资源 | H1/H2/DP02，证真实 execPath、peer/incarnation/限额/背压/取消/回执；无开放 TCP；不默认 Effect RPC/Cluster 成为公开协议或第二服务 |
| adapter execution | TypeScript SDK / immutable audited tgz，可信 R2 broker + 受控进程，R3 未证隔离禁止 | H4/ED06 与 #10 exact ABI；Effect 不替代 OS 隔离，不能凭 fork/permission/worker 宣称 sandbox |
| presentation shell | 新版宿主兼容 React、external store/useSyncExternalStore、scoped CSS/tokens；React 局部 hooks | 不强制 Effect UI（4.2 experimental）或第二 React；不必先建通用 Redux/Zustand |
| server-state / read projections | §22.7.2.1 推荐：React useSyncExternalStore + 单一授权 ViewClient/immutable ViewStore；初始 invalidation + authorized Snapshot，证 C08 后可用 Delta（Proposed） | TanStack Query 仅独立非权威查询有实证净收益时采用；不叠加客户端业务 DB；权限/expiry/fence、事件/receipt 归原 owner；H1/H2/H5 |
| geometry/time | 纯 TS Observation Engine、D3 局部 scale/ticks/geometry、必要成熟空间索引（按实际 hit-test/profile） | 原 Atlas 核心观察语义、相机/手势/层级独立，时间坐标非业务层级 |
| virtualization | TanStack Virtual 用适合的 DOM list，场景可见裁剪独立 | Canvas/GPU 用实际渲染/资源/交互指标，非 DOM 数量 |
| rendering | React + DOM/CSS 语义/控件 + DOM/SVG vs PixiJS v8 稳定线主场景两组对照，Canvas2D 对照 | 不默认最少依赖胜出；先正确性/无障碍/体验，再性能/容量/维护；择一生产主场景，WebGL/WebGPU 依真实后端，不预建通用 renderer |
| animation | **Motion for React** 优先验证复杂布局/手势/过渡；CSS/WAAPI 简单动效，Pixi ticker/rAF 场景动画 | 不重复管理时钟/观察生命周期；normal/reduced motion 都保留事件语义；非必须所有动效走 Motion |
| UI primitives | React Aria / Radix 等成熟无障碍 headless primitives 有界比较；宿主原生 token 优先 | 按实际控件复用，不堆多套 UI kit；具体版本/许可/宿主集成待核实 |
| diagnostics | Effect logging/tracing/metrics + DSH logger bridge；OpenTelemetry API/SDK 按需本地 tracing | 统一 trace/correlation、队列/资源指标，不默认外部 collector 或外发企业数据 |
| test | Node Test 保留旧回归、Vitest 新 TS/React、Playwright actual browser、fast-check 关键 property-based 测试候选、独立 Python oracle | 不强制搬迁旧测试、不改 #10 封存；Effect TestClock 虚拟时间不代替真环境、模型化/变异测试按 J05 |
| source gates | tsc strict + Nx 项目级边界 + 单一 lint/format 工具（按实际 Nx 规则及目标 workspace）、dependency-cruiser 或等价包内真实 import graph、bundle 检查 | 架构负例确实拒绝违规；不重复引入格式化/依赖工具 |
| future capability | Worker/Rust/WASM、WebGPU 专项优化、Three.js/deck.gl 三维或地理场景、Workflow engine/OTel collector | 有真实业务目标/瓶颈才选，不作为当前必要依赖；保留研究而非删除 |

上述表覆盖核心运行、持久化、响应式、状态/规则、原生宿主、图形、工程工具与诊断。不是要求把所有备选一起安装。核心推荐组合是 Node26 + TS + DSH/Cordis + Effect4 + SQLite + React；TanStack DB、Motion、typed SQL、XState 等是按具体责任的优先评估，不同于永久排除。若 Effect 稳定 API/目标环境不能闭合真实生命周期、取消/恢复、可靠事务或资源预算，才选择原生对照或其他成熟库；不以“原生少依赖”作为默认获胜条件。保留 Effect 的内部编排价值，不令外部 SDK/业务协议/纯规则依赖 Effect。所有实际依赖需免费开源、源码可审计、精确锁定、许可/供应链/安全核验；本表不称已审计全量许可证。

**Final Readiness 版本候选补核（2026-12-09）**：官方 [Node 26.15.0 LTS 安全发布](https://nodejs.org/en/blog/release/v26.15.0/)、[pnpm 12.27.0](https://pnpm.io/blog/releases/12.27.0)、[TypeScript Go 发布记录](https://github.com/microsoft/typescript-go/releases)、[Effect 4.2](https://effect.website/blog/releases/effect/42) 支持本轮目标候选方向。Node 26.15.0 是本日安全补丁候选，实际开工时重新核验安全状态及目标制品；根 `engines.node: ^26.0.0` 是范围而不是已锁精确运行时，`packageManager: pnpm@12.27.0` 与 catalog TS7.0.2 是配置候选而非安装实证。具体 npm 包名/编译器发布形态、Windows 安装、DSH/Cordis 与 peer、node:sqlite API/实际 SQLite、Effect4.2 稳定子集/资源和候选 renderer 均未在目标环境验证。不能凭 upstream release 宣称依赖图、ABI、锁或安装通过；M0/M1 依 J04 授权及实证收敛，不在本轮修改根 package 或生成 lock。

**新增当前公开证据（2026-12-09）**：[Node 26.14.0 release](https://github.com/nodejs/node/releases/tag/v26.14.0)、[LTS schedule](https://github.com/nodejs/Release)、[DSH development](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/development.md)（官方说明覆盖 Node26，不等实际新 release 插件 API）；[Effect 4.0 stable/LTS](https://effect.website/blog/releases/effect/40)、[4.2 release notes](https://effect.website/blog/releases/effect/42)、[ManagedRuntime](https://effect.website/docs/v4/runtime)、[Schedule](https://effect.website/docs/v4/scheduling/using-schedules)。Effect v4 有 stable、unstable、experimental API，优先稳定核心；4.2 发布说明与实际 npm 精确 patch 尚需核验，不把 effect/ui 当成熟替代 React。[TanStack DB 1.0 RC1](https://tanstack.com/blog/tanstack-db-1.0-rc1-going-all-in-on-oracles) 为明确 RC 证据，不宣称 1.0 已正式稳定；[Kysely SQLite driver](https://kysely.dev/docs/getting-started?dialect=sqlite)、[XState stable v5](https://stately.ai/docs/xstate/v5/machines)、[Motion layout](https://motion.dev/docs/react-layout-animations)、[Pixi renderers](https://pixijs.com/guides/components/renderers/)、[OTel JS](https://opentelemetry.io/docs/languages/js/)。本轮实际做官方资料及既有固定源码对照，没有执行新版本 npm 安装、DSH、数据库、图形或并发基准，未完成全依赖许可证审计。

**运行时/存储方向确认（Accepted direction，2026-12-09）**：用户在 Node24/26 与 SQLite 驱动比较后回复“可以 那就这样吧”。明确 Node26 LTS 为目标首选、Node24 LTS 为兼容备选，不将两套运行时同时作为生产基线；实际补丁须含当前安全修复。固定 Node v24.24.0、v26.14.0、v26.15.0 的 deps/sqlite/sqlite3.h 读取均为相同 blob 30d431bc34ae21b25cb1906ca0b88cbb5d2b3ac2、SQLite 3.54.1（实际部署仍须核实）。SQLite 优先采用 3.54.1 或更新合格修复版，node:sqlite 为已确认目标驱动（better-sqlite3 仅重大缺口备选），Effect 4.2.x 稳定核心优先验证，Effect SQL 仅证显著净收益时采用，单一可信业务进程/事务写入 owner 保持。此为方向批准，未冻结 driver、具体 SQL API、Node 补丁或完整 F1–F5；未授权工程或改变 #10。

**SQLite 驱动收敛（Accepted direction，2026-12-09）**：用户明确“还是使用 node sqlite 吧”，在原 Node26 LTS/SQLite/Effect4.2 方向上确定 node:sqlite 为正式工程目标驱动；不继续将 better-sqlite3 与之作为两个平行默认实现。better-sqlite3 保留为实际功能、稳定性、性能或供应链重大缺口触发的复审备选，不预装。两者使用 SQLite 引擎，驱动 API 丰富度不等于 SQL 引擎能力；实际版本、编译选项、扩展及事务行为仍以产物为准。

证据：[Effect 4 2026-07 更新](https://effect.website/blog/effect-v4beta-july-recap) 明确 sql-sqlite-node 已由 better-sqlite3 切换到内置 node:sqlite；[当前 SqliteClient API](https://effect.website/docs/v4/api/sql-sqlite-node/SqliteClient) 明示 unstable（读取的文档版本 4.0.5，不等实际选定 npm 版本），单连接串行、prepared statement cache、默认 WAL、busy timeout 默认 5 秒、写连接事务 BEGIN IMMEDIATE、同步 busy wait、备份支持，不支持 streaming query/updateValues。Effect 4 核心稳定不等于 SQL 模块稳定，故 Effect SQL 仍为有界验证候选而非已确认实现。实读 [Node v26.14.0 API 源](https://github.com/nodejs/node/blob/v26.14.0/doc/api/sqlite.md) blob a5044ba：node:sqlite Stability 1.2（RC），自 26.11.0 DatabaseSync/StatementSync 为文档级弃用别名，新直接代码优先 Database/Statement（实际目标版本核对）。[better-sqlite3 v13.2.0](https://github.com/WiseLibs/better-sqlite3/releases/tag/v13.2.0)（2026-11-14，MIT，node>=22）具成熟接口与独立原生扩展；真实制品供应链另审，不因生态更丰富默认引入。

工程仍保留 §14/DP01–04/H3 的独立可信 owner、单写入者、短事务、授权 fence/basis/receipt/journal 原子性、BigInt 编码、WAL 修复版本及故障恢复门槛。本轮按用户新增收益原则，推荐先以窄 node:sqlite typed repository 承接上述行为，Effect SQL 只做有界收益/兼容比较（详 §14.6.3，具体实现仍 Proposed）；不得以默认 WAL、BEGIN IMMEDIATE 或 busy timeout 代替可信事务设计。同步 SQL 或 busy wait 仍会阻塞业务进程事件循环（不是 DSH 主进程），需要有界事务、查询与等待预算，必要时复审可信执行边界。不使用 Effect SQL 时采用窄 node:sqlite typed repository，不影响既定 Effect runtime/业务协议；禁双连接所有权、任意扩展加载与引入第二生产驱动。没有目标环境/性能/可靠性实测，不宣称功能或速度全面优于 better-sqlite3；本决定不是 Task Ready、生产验收或新增实施授权。

**统一依赖治理横评与建设方向（Accepted direction，2026-12-09；具体配置及版本待实证）**：用户要求整个项目统一管理依赖包。对比 [pnpm Catalogs](https://pnpm.io/catalogs)、[Yarn Catalogs](https://yarnpkg.com/features/catalogs)（4.10 起默认插件）与 [Constraints/Workspaces](https://yarnpkg.com/features/workspaces)、[Bun Catalogs](https://bun.sh/docs/pm/catalogs)、npm workspaces、[Syncpack catalog policy](https://syncpack.dev/version-groups/catalog/)、[Renovate npm manager](https://docs.renovatebot.com/modules/manager/npm/)、[Nx dependency strategies](https://nx.dev/docs/kb/dependency-management)。pnpm/Yarn/Bun 均支持集中版本目录，不能以其他工具没有 catalog 为理由选 pnpm；优先 pnpm 12 现行稳定线，官方 [12.27.0](https://pnpm.io/blog/) 2026-12-04 发布，作为候选工具版本；选其 workspace 隔离、Node/npm 生态、现行项目习惯与供应链设置。Yarn4 catalogs+constraints 是有力备选，Bun 安装器可与 Node 分离但没有明确迁移收益，npm 基础 workspace/overrides 不能等价承接集中直接依赖目录。推荐组合为 **pnpm Workspace + 单一默认 Catalog + 单一根 lockfile + Syncpack CI + Renovate 开源自托管（后者择机启用）**。Syncpack（[MIT](https://github.com/JamieMason/syncpack)）负责检查而非安装，Renovate CLI（[AGPL-3.0-only](https://github.com/renovatebot/renovate)）负责分组提议升级而非决定采用；不依赖商业服务。Nx/Turborepo 属于任务图/affected/cache，不替代包管理器。用户随后明确认可自 M1 轻量引入 Nx 开源核心，不延至大规模建设后；保留标准 workspace、package scripts 与 tsc build graph，不迁移至 Nx 专属业务结构，不引入 Turborepo。

工程候选规则（承接 J04 的共享 integrator，无实际配置或开工授权）：
- 根 package.json 锁 packageManager/engines，pnpm-workspace.yaml 管 workspace 路径和单一默认 catalog（核心直接依赖先锁精确版本）；各包 package.json 仍声明实际使用的 dependencies/devDependencies；共享直接依赖引用 catalog:，内部依赖 workspace:，不得通过根包安装掩盖隐式依赖。根 pnpm-lock.yaml 记录实际传递依赖/完整性/peer context；catalog 统一声明不保证整个传递图每个库只有一个版本。
- React/ReactDOM、Effect 同家族、宿主 Cordis 与 DSH 实际共享模块，分别按 peer/API/bundle/运行身份验证；内部选定具体版本与公共 SDK 的 peer 兼容范围不是同一约束。正式企业 Adapter 为独立工程与独立 lockfile，遵 ED06 精确制品和 SDK 兼容，不强行共享主仓 lockfile。发布时核实 catalog:/workspace: 被转换为有效外部依赖，不能把内部协议漏给企业安装端。
- catalogMode: strict 可约束添加行为，Syncpack catalog policy + CI 验证手改清单、版本漂移与允许例外；不能把 catalogMode 当完整政策门禁。overrides 仅对已验证安全修复或兼容问题按范围使用，不强制所有传递包同版本、不盲目覆盖 peer。实验性/RC 版本隔离实验分支，不默认进入生产 catalog。
- 冻结 lockfile、严格 peer 检查、受控安装脚本、审核许可/来源/完整性；[pnpm 安全设置](https://pnpm.io/settings) 的 release age、trust policy、build approval 依精确版本实际校验，安全修复经审查可例外，不绕过检查。离线镜像/缓存不默认搭建新服务；实际 ED06 及内网制品验证才决定。无凭据、真实企业内容、#10 封存域进自动升级。
- 版本更新由 Renovate 产生独立 PR；Effect 相关包、React/ReactDOM、PixiJS 相关插件分别按兼容族分组，Node/TS/SDK 等重大升级做 GOV003 审查；安全补丁优先，功能更新经 CI/独立回归，禁止初期自动合并；共享 integrator 审核 catalog/lock/公共协议，团队成员或 Agent 不各自生成竞争版本。
- 退出验收：相同 lock clean install、违规 literal version/未申报 import/peer 冲突负例、包隔离与实际 singleton、批准新依赖/升级组、打包后的 SDK manifest 合法、依赖安全/许可证及 CI；保留原 SIM、rc.2、#10 独立验收边界。未安装 pnpm12.27/Syncpack/Renovate/Nx、未运行上述测试、未启动 bot 或锁新依赖；建设方向已确认，实际配置及工具版本由目标环境和供应链校验后锁定，不增加单独专项或任务。

**轻量 Nx 工程编排决定（Accepted direction，2026-12-09）**：基于 `4fa4a55b8720a29f59bc9498b1a55eac9b431463`，用户询问后续 Nx 接入成本，经比较标准 workspace 的渐进接入与从骨架开始的架构治理收益后回复“可以”。采用 pnpm Workspace/Catalogs + Syncpack + 按需自托管 Renovate + Nx 开源核心 + 包内 import graph 检查 + GitHub Actions。参见 [Nx 既有仓库接入](https://nx.dev/docs/getting-started/installation)、[项目与任务图](https://nx.dev/docs/features/explore-graph)、[模块边界](https://nx.dev/docs/features/enforce-module-boundaries)、[任务缓存](https://nx.dev/docs/features/cache-task-results)。只采用免费开源、本地可审计能力；不要求账号、云端缓存、付费 Conformance、分布式执行服务。Nx 是开发依赖，不进入生产 runtime/Adapter SDK，不要求所有领域拆为独立 npm package。

| 责任 | M1 工程要求 |
| --- | --- |
| pnpm | 依赖解析、单根 lock、catalog、workspace；真实外部 SDK 依原独立制品协议 |
| Syncpack | 版本与 catalog 声明检查；不代替实际 peer/传递依赖检查 |
| Nx | 识别实际 workspace 包；项目图、任务图、affected、项目级约束、仅确定性本地缓存；复用实际 package scripts、声明 inputs/outputs/dependsOn，缓存默认不覆盖真实验收 |
| 包内架构检查 | dependency-cruiser 或等价可执行 import graph；同一 worknerve package 内核与六域的边界、alias/re-export/dynamic import/bundle 等沿 J04 正负例；不以 Nx 标签代替文件级约束 |
| Renovate | 按需开源自托管更新提议；CI 及人审后合流，不自动升级或改 #10 |
| CI | 完整干净构建/测试/架构检查为基准；affected 只作为已证明安全的优化，schema/catalog/lock/TS 配置/工具链/共享 fixture 等变化须正确失效，不能可靠确定影响时回退全量检查 |

Nx 只缓存可复现且无外部副作用的任务，如在输入闭合时的 typecheck/build/纯单测。实际 DSH/网络/真实 Adapter、故障注入、安全隔离、性能测量、独立验收及发布任务不得以缓存命中作为执行证据，默认不缓存。M1 使用实际脚本和 CI 证明项目/任务图依赖方向、合法与非法跨包/包内 import、共享输入变化失效、缓存命中与无缓存结果一致、affected 不遗漏受影响目标、全量回归及禁缓存任务实际运行；负例与失败路径明确。先在隔离分支实施，目标 Nx 正式稳定版本与 Node26/pnpm/TS7 的兼容性、Windows 原生工具及许可证/供应链核验后锁定；不强制复制上游插件配置。具体 Nx 配置和脚本由 Codex 在上述边界内完成，尚未安装/运行 Nx，未改变工程任务、#10 独立域或任何代码。

**技术净收益原则（Accepted，2026-12-09）**：用户明确“看收益对于额外增加复杂度是否划算，如果一般那就不管了”，并要求回归主线。适用于本项目技术依赖、运行框架、算法优化、基础设施和开发工具增量：先满足已确认业务、正确性、安全、兼容、真实验收和开源可审计硬条件；比较实际减少的自研实现/缺陷/维护成本、能力或资源改善与引入、集成、升级、测试、认知、许可和供应链成本。收益一般、未证或已有机制足够时不默认引入，不持续开展专项；不能以减少依赖数量为目标而重新自研成熟通用机制，也不能为省成本弱化安全与验收。局部可逆技术由 Codex 在获准范围按此选择，重大变化按 GOV003 审查。该原则确认不等于确认 F1–F5 或批准新增依赖/工程。Effect SQL 的本轮推荐、同一事务 owner 及具体实现见 §14.6.3；其余可选能力依该原则回到实际业务链和证据，不扩展候选池。

**B. 前轮历史版本与机制证据（仅供对照，不再作为目标版本）**：
- [Node v24.16.0 SQLite 源](https://github.com/nodejs/node/blob/v24.16.0/deps/sqlite/sqlite3.h) 实读 blob 5d7f82b，SQLITE_VERSION 3.53.0；[Node v24.22.3](https://github.com/nodejs/node/blob/v24.22.3/deps/sqlite/sqlite3.h) blob 30d431b，3.54.1。源版本包含 WAL-reset 修复后的版本线，不等目标二进制证明。SQLite [WAL 官方说明](https://sqlite.org/wal.html) 记载修复始于 3.51.3，指定回移 3.44.6/3.50.7；生产实际 source ID/patch 与安全更新需核验。官方 [Node 24 SQLite API](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html) 明确同步数据库、timeout/BigInt 等接口；[child_process](https://nodejs.org/download/release/latest-v24.x/docs/api/child_process.html) 说明 fork 继承 IPC 与默认 execPath；[权限模型](https://nodejs.org/api/permissions.html) 不能作为恶意代码保证；[PixiJS 渲染文档](https://pixijs.com/8.x/guides/components/renderers) 说明 Canvas/WebGL/WebGPU 后端，不能推断目标性能。
- 实读 [DSH 固定参考 package.json](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/package.json)（246b7c6）：Node ^24.22.3 或 >=26.13.1，pnpm 11.28.5，TS ^6.0.3，tsdown ^0.22.2，Vite 8.2.2，Vitest ^4.1.11；同 commit ui-renderer 981ac6d、ui-chat b484a9e：React ^19.3.1 为 dev dependency、Cordis peer，ui-chat TanStack React Virtual 3.14.10。实际宿主不必等于此参考；不能推断第三方插件直接 import React 的公开 ABI。WorkNerve 根 package 当前 Node ^24.16.0/TS5.9.3/pnpm12.18.0/Ajv8.18.0，未安装或升级任何依赖。
- 本轮 Linux x86_64 本地临时目录执行 Node v22.16.0 内置 node:sqlite（实际 SQLite 3.49.1，ExperimentalWarning），DELETE journal、synchronous FULL、3 张独立 fact/receipt/journal 表，fork 继承 IPC。子进程在 BEGIN IMMEDIATE + fact INSERT 后 process.exit(41)，新子进程读取 [0,0,0]；第二个子进程完成三表 INSERT/COMMIT 后未回 IPC 响应即 process.exit(42)，重启读 [1,1,1]；prepared statement setReadBigInts(true) 读取 9007199254740993n 与写入精确一致。3 项通过的是一次性合成机制冒烟，不是正式事务协议或独立 oracle；process.exit 并非强制 kill/断电；未测试 WAL/权限/并发、目标 DSH/Windows、真实性能或恢复回执重试完整逻辑。临时文件已清理、无仓库工程改动；未归档完整脚本/日志，不作为正式可复验验收报告。该环境 SQLite 不符合当前 WAL 修复基线，不能作为生产验证环境。

**C. 合并原 H/DP 探针为一次有限技术基线验证（工作包候选，不增加专项/验收门槛）**

| 实验 | 最小可执行产物、首选 | 退出与失败分支 |
| --- | --- | --- |
| Host Lab (H1/H2) | 真实目标版本最小 DSH plugin backend/client、React singleton、slot、合法 caller 与 native route/retention | 记录实际版本/loader/可用公开 API、卸载及真实交付证据；不证则仅合法 UI/显式工具或对应路径 blocked，必要 FR 不可跳过 |
| Runtime Lab (H2/H3/DP02) | fork + inherited IPC/typed DTO、Effect Scope/Fiber/Queue/Schedule、单业务 owner、disconnect/restart、撤权 gate、并行 DSH 生成 | 首选通过则采用；无法信任/稳定执行则比较受 ACL 约束的 named pipe 或满足同一授权/资源的进程内拓扑；不建设两套核心。Effect 4 稳定 API 为首选，与同场景原生机制对照，真实安全/资源/维护成本决定最终采用 |
| Storage Lab (H3/DP01/03/04) | 已确认 node:sqlite on Node26 LTS Windows；§14.6.3 窄 typed repository 推荐路径，sqlite_version/source_id、短事务、BigInt/codec、WAL/backup、迁移、崩溃/IO/locked/fence/receipt 与现实负载 | 验证修复版本、独立 oracle/资源；Effect SQL 仅在同一小型原子命令证明显著净收益后采用，不建两套生产实现；驱动重大缺口才按 GOV003 复审 better-sqlite3；不放宽授权 |
| Executor Lab (H4/ED06) | R2 审核制品/最小 broker 真实执行，R3 隔离边界与无管理员实际能力、离线 tgz/ABI | 不把 process/permission 当 sandbox；R3 无证明一律 blocked；#10 继续原独立域，ABI 不在 lab 改 |
| Render Lab (H5/DP04) | React 共享观察 engine，DOM/SVG vs PixiJS 主场景同一操作/授权 fixture，Canvas2D 对照 | 原 P2 37 项等价/增强、正常动效/减少动画、真实物理输入、500/498 与深层数据、DSH 并发/长时运行；记录原始结果、用上表择一主 renderer，失败先修结构，不删能力 |

M0 基线保护后，先获独立授权完成影响正式选型的验证再锁生产依赖；允许不受未决选择影响的 M1 合成 workspace/contract/纯域/测试基础并行，不能将 H2/H4 的完整实际验收人为设成所有合成代码前置。正式路径受各自证据 gate；不满足则 Adopted/Rejected/Blocked 及影响明确，禁止维持两套生产实现或以测试不足强行采用。每项记录精确环境/版本/命令/独立预期/实际与失败/证据/退出结论；目标 DSH 与用户内网/Windows 环境尚未取得，未实际运行这 5 个 Lab、未锁新依赖版本或审核所有许可证。仍待用户明确批准本轮技术原则及必要验证授权，不自动确认 J06 F1–F5、TD 或工程任务。


### 综合选型矩阵（历史研究候选，供对照，不是本轮推荐基线）

<a name="关键取舍的实际证据"></a>
<a name="组合结构与最小实际调用历史-effect-first-示意"></a>

历史资料：旧选型矩阵、固定源码证据及早期组合图已由 §12 现行技术基线和 J02 承接。原完整段落、图源、示例及依据见[固定版本](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/STRUCTURE.md#综合选型矩阵历史研究候选供对照不是本轮推荐基线)；不作为当前并行实施方案。

### 有界实证与收敛条件

| 实证 | 独立预期 / 失败分支 |
| --- | --- |
| H1 原生插件与 UI 双端打包 | 实际获准 DSH 版本、Node、client loader、React 单实例、slot/conversation node 注册/释放、主题/导航；构建产物可经内网 npm 获取，卸载无残留；不支持则安全降级为合法页面/定位，必要 FR 不满足则阻断 |
| H2 宿主可信身份、Context 和外发 | 两主体/两 scope、无资源声明/伪造 caller、跨模型目的地、撤权、历史保留；旧权限无交付，无法核实 route/retention 则阻断相应数据，不能靠宿主准入代替授权 |
| H3 Runtime / 响应式 / 事务 | 合成 REQ-050 + C08/PER oracle，重复/乱序/断电/取消/时钟跳变，事件及 receipt 不丢、不伪造；增量等于同 basis 全量；worker/队列溢出正确 invalidation 与重同步；先测 TS，真实瓶颈再评估 native |
| H4 Adapter 执行与分发 | ED06 已批准固定制品、无 lifecycle script/用户端编译、锁定闭包，Windows 无管理员限制下的文件/网络/进程/凭据/IPC 负例；未验证安全隔离不得运行不可信代码 |
| H5 前端 P2 与并发 | 500 项及深层、原交互、滚轮/触控板、主题、撤权、重连、后台采集同时 DSH 生成，测延迟/资源/主线程长任务；未达要求先优化算法/虚拟化，必要时再 Rust/Worker |

这些是现有 FR/P2/EP 相关证据路径，非新增发布门槛、任务或工程授权；沿现有 Issue 复用，不为每个库创建任务。全部候选依赖须免费开源、源码可审计、锁定版本、核实实际许可证与供应链；本轮未进行全依赖许可证审计、安装、性能或真实宿主测试。建议用户确认修订后的总体组合（Cordis 宿主装配、纯 TS 领域、Effect 内部运行时优先实证、自有业务响应语义、React 原生前端、授权/schema 与开放边界）；具体依赖由有界实证决定，其余可逆库由实施 Agent 在已确认约束内落地。数据库保留单独决策；依赖 DAG、运行拓扑及 package/file 结构依据下列边界设计，不再逐库专项。仍为 Proposed，不能宣称 T-DoD/工程 Ready。

### 核心选型反向审查：复用运行机制，不自研通用框架（2026-12-08，历史 Effect-first 研究候选）

历史资料：原 Effect-first 选型对照及实验建议已由现行技术基线、H1–5 和 DD03 运行机制承接。原完整段落、图源、示例及依据见[固定版本](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/STRUCTURE.md#核心选型反向审查复用运行机制不自研通用框架2026-12-08历史-effect-first-研究候选)；不作为当前并行实施方案。

**保留仍适用的内部运行机制候选图（Final Readiness 核对，2026-12-09）。** 下图原样取自 806401e：只表达 Effect 内部资源编排、纯规则、持久 journal、受信 basis/CAS 和可选计算复用；Cordis/Host bridge 为生命周期与受信宿主接缝，不表示进程内拓扑优先，也不表示 Effect 已采用。具体拓扑以 J02-G、SQLite 与现行 §12、共享权限/事务以 J03 为准；F1 及 H1/H3/H5 仍须确认或实证。TanStack IVM/Rust 不预装。

```mermaid
flowchart TD
 D[DSH Cordis owner] --> B[Host bridge / Promise facade]
 B --> M[WorkNerve Effect ManagedRuntime candidate]
 M --> O[Scoped synchronization / subscription / timer]
 O --> Q[Effect queue / stream / schedule / cancellation]
 O --> P[Pure TS domain rules and dependency evaluation]
 P --> J[Trusted transaction / durable change journal]
 J --> A[Authorized basis / recompute / CAS]
 A --> S[Authorized Context / Perception delivery]
 P -.optional pure projection.-> T[TanStack IVM / future Rust]
 D -.revoke and dispose.-> M
```

## 13. 软件结构联合收敛（SW-02/03/04/05，Accepted direction / detailed design Open，2026-12-08）

用户审阅 §13.6 两套详细架构图和调用链后回复“这个没有问题”，确认采用 **方案 B：纵向领域模块化 + 共享核心与运行机制 + 独立契约及开放能力 + DSH 原生装配**。本节以 B 为现行软件组织方向；A 横向 core/runtime 分包候选退出首选，历史完整证据见 [横向 A 与纵向 B 的完整对照、原 A 的文件树和图](https://github.com/LordVenatagon/dsh-worknerve/blob/fd55af15efbd8be408dc892982ecbad429280442/docs/research/SOFTWARE-ARCHITECTURE.md#6-横向分层与纵向领域模块化的对照方案-abproposed)。保留原运行拓扑、纵向调用与安全边界，具体进程/数据库/Effect/TanStack 及版本仍依 §12 H1–H5 和后续设计决定。用户确认不代表 Theory Complete、Task Ready 或新工程授权。

承接 §11 总体架构与 §12 技术栈修订，目标 TD-02/03/04/07；以 GOV-002、产品路线、C08/PER/CTX/T05/T06、原 Atlas/rc.2/FR/P2/EP 为约束。包名和局部文件名为候选，按真实需要创建，不提前建设后续领域或重写在途工程。方案 B 的独立权威、图、文件结构及 import 约束如下。

### 1. 纵向领域模块化、软件包及依赖（Accepted direction）

**B：纵向领域模块化（用户确认方向）。** 一个内部可信 worknerve package 容纳领域、共享核心、应用能力、runtime primitives、infrastructure 和唯一 composition root，保留外部 contracts/SDK/executor/presentation/DSH package 物理边界。每领域内部 Domain/Application/Ports/Tests 内聚；纯 Domain 仍禁止 Effect/DSH/React/IO。Shared Runtime 只负责通用执行机制，不拥有业务权威。Authorization 与 Data/Transaction 归共享核心；Transaction 是 Data Kernel 的通用原子提交机制，非第二事实所有者。数据库实现待选，事务协调与 fence 仍同线性化边界。

```mermaid
flowchart TD
 subgraph HOST[DSH Host]
 AG[Agent Runtime]
 CV[Conversation]
 CO[Cordis plugin host]
 end
 subgraph HP[dsh-plugin]
 G[Gateway / caller and delivery guard]
 HB[Agent bridge / host adapter]
 SL[UI slots]
 LC[Composition / lifecycle]
 end
 subgraph UI[presentation]
 AT[Atlas / Observation Engine]
 TASK[Task Workspace - later]
 CHAT[Conversation UI / professional modules]
 ST[Authorized External Store]
 end
 subgraph W[worknerve - trusted business package]
 CAP[Open Capability Layer / trusted registry / authorized invoke / subscription / locator / contribution]
 subgraph DOM[Business domains - each Domain / Application / Ports / Tests]
 IN[Integration / assets / instances]
 AD[Adapter / collection / mapping / commit]
 CT[Context / query / relations / evidence]
 PE[Perception / relevance / impact / attention]
 BI[Agent Binding / scope / attribution]
 EV[Evolution / feedback / review]
 FU[System Knowledge / Task Planning / Workflow Control / Action and Verification - later]
 end
 subgraph K[Shared kernels]
 CA[Data Kernel / canonical identity / facts / relations / evidence]
 AU[Authorization / policy / scope / fence]
 RE[Reactive Kernel / dependency index / dirty / basis]
 TX[Transaction / atomic commit / journal / recovery]
 end
 EF[Shared Runtime / Effect Scope / Layer / Fiber / Queue / Stream / Schedule]
 IF[Infrastructure / persistence driver / Worker / transport / credentials / diagnostics]
 ROOT[Single internal composition root]
 end
 P[contracts / Canonical Protocol / Capability DTO / Adapter Wire]
 SDK[Adapter SDK]
 EX[Controlled Adapter Executor]
 EXT[Public / enterprise Adapter artifacts]
 HOST <--> HP
 HP <--> UI
 HP <--> CAP
 UI <--> CAP
 CAP --> DOM
 CAP --> AU
 DOM <--> K
 DOM --> EF
 K --> EF
 TX --> IF
 CA --> TX
 AU --> TX
 RE --> TX
 ROOT -.compose.-> CAP
 ROOT -.compose.-> DOM
 ROOT -.compose.-> K
 ROOT -.compose.-> EF
 ROOT -.compose.-> IF
 W --> P
 SDK --> P
 EX --> SDK
 EXT --> SDK
 AD <-->|controlled IPC| EX
 EX --> EXT
```

以上为运行职责图，箭头非源码 import；客户端通过宿主 gateway 访问 capability，不直接 import 后台 worknerve；Presentation 的注册/渲染在客户端，可信 capability 的声明/授权/订阅/消费在服务端，不能退化为 DTO 或通用 service locator。开放模块只能调用声明的最小操作；不把运行时容器、全部业务数据或内部 journal 暴露给外部。

```text
packages/
  worknerve/src/
    domains/
      integration/
      adapter/
      context/
      perception/
      binding/
      evolution/
    kernels/
      data/
      authorization/
      reactive/
      transaction/       # part of Data Kernel mechanism, not competing fact store
    capabilities/
    runtime/             # generic Effect runtime primitives
    infrastructure/      # trusted concrete adapters
    composition/         # single root; package public facade
  contracts/
  adapter-sdk/
  adapter-executor/
  public-adapters/<actual platform>/
  presentation/
  dsh-plugin/
```

以 Perception 为例（仅示意局部文件名）：domain/{relevance,signal,impact,attention}.ts；application/{evaluate,acknowledge,update-profile}.ts；ports/{observation-store,authorized-context}.ts；tests/；index.ts。Domain owns pure rules; Application owns use case and orchestration; Ports owns necessary interfaces; actual storage adapter is under infrastructure (or domain-private adapter if needed, not another authority); tests include local pure tests and independent integration oracle remains root tests. 不要求每域机械创建全部目录，未来领域只有实际授权建设时才新增。

**B 的严格代码依赖与防回退条件。** 物理 package DAG：dsh-plugin→worknerve/presentation/contracts；worknerve→contracts/adapter-sdk；presentation→contracts；adapter-sdk→contracts；adapter-executor→adapter-sdk/contracts；public-adapters→adapter-sdk。内部依赖示意（每个箭头允许方向，不是强制调用）：

```mermaid
flowchart TD
 H[dsh-plugin backend] --> F[worknerve public facade / composition]
 F --> C[Capability facade]
 F --> I[Infrastructure implementations]
 F --> R[Shared runtime implementation]
 F --> A[Domain application services]
 C --> A
 C --> KP[Kernel public ports]
 A --> D[Same-domain pure model and ports]
 A --> KP
 A --> R
 I --> D
 I --> KP
 I --> R
 KP --> KM[Pure kernel model and contracts]
 D --> KM
 D --> P[contracts]
 KM --> P
 R --> EP[Effect / Node primitives]
```

runtime/ 不 import 领域应用、仓储、capabilities 或 composition；infra 实现依赖纯领域/核心 ports，应用不 import infra 实现。若某 port 需要异步返回，使用框架中立 Result/Promise/AsyncIterable 或纯类型，应用内 Effect bridge；不强制所有领域业务端口都定义为 Effect。Context 与 Perception 的交互经 Context authorized read port，Context 不 import Perception；同理 Binding 通过证据/关系端口，Evolution 通过 approved operation ports/组合层，不制造循环。跨领域只允许其明确公开 index/ports，不引用 private implementation；需要反向协作时抽窄 port/由 composition 注入。依赖约束须通过静态 lint/import 图与纯 domain 编译/测试入口实证，目录自身不等于边界。根 facade 不导出内部 scope、transaction、service container；SDK/client 不能导入 worknerve。若后续出现独立发布、实际信任隔离或资源运行需求再按证据拆包，不为每领域建独立服务。

**同业务链对照（合成 REQ-050，原契约不变）。** 部署失败事实经 C08 原子提交→授权 Context→Reactive dirty→Perception 评估→原子 observation/receipt/cursor→授权投影→Atlas/会话。A：runtime/adapter→core/adapter→runtime/data→runtime/context→runtime/reactive→runtime/perception→core/perception→runtime/data→runtime/capabilities→presentation。B：domains/adapter/application→同域 domain→kernels/transaction（injected store/fence）→domains/context/application→kernels/reactive→domains/perception/application→同域 domain→kernels/transaction→capabilities→presentation。两方案都需要完全相同的持久提交、基线、撤权及失败恢复；任何时点都不允许直接读取原始 Adapter cache 或让前端决定风险。差异只在规则和应用编排是否按领域邻近、通用运行机制是否与业务所有权分离。新增风险规则 A 需跨 core/runtime 管理，B 通常集中于 perception 域；修改共同授权/事务/协议仍需要跨域契约审查，不因 B 而自动独立。

采用 B 的理由：领域所有权清晰、便于按模块维护，保留实际必要的物理包与进程隔离。不是说 A 不可行或 B 更快；若静态边界无法落地或有独立发布/信任边界的实证，可按 GOV-002/ADR 局部拆包。B 的事务、授权、领域权威和运行机制保持分离；不将 shared runtime 变成所有业务应用服务的汇聚处。历史 A/B 对照见上述固定提交，不重复维护两套现行文件树。

### 1.1 物理边界及协议源约束

采用 pnpm workspace；contracts 按 canonical、capability DTO、adapter wire 子路径隔离，不暴露内部授权 handle/凭据/DB。Canonical Schema 唯一现行源继续 reference/S1-RC02-05/schemas/protocol.json，构建时生成或打包精确版本，不创建可独立编辑的竞争 schema；Ajv 在可信校验边界。Adapter SDK 只用必要 canonical/adapter DTO，客户端只用获准 capability DTO；客户端不得导入 worknerve 或 dsh-plugin/backend。后端只使用 worknerve 公开 facade 和宿主接口，执行器不导入 worknerve；public-adapters 依 SDK 独立制品发布。源码路径与包发布/部署边界不同，外部制品与受信 IPC 按 ED06。Rust 按实际计算需求新增可信实现，未采用不建空 crate。未来领域按实际需要新增，不机械建立空包。原 A 中各域纯规则和运行职责、完整架构图及文件细节保留于固定历史提交，B 以同域内 Domain/Application/Ports 和共享 kernels/runtime/infrastructure 承接，不取消原职责。

### 2. 首选运行拓扑与资源责任

**现行候选以 J02-G 为准：DSH 管理独立可信业务进程优先验证方向已批准，进程内仅为可证备选，最终拓扑尚待实证。** 下述历史进程内方案用于比较：从 DSH 后端进程内单个可信 WorkNerve runtime 开始，Cordis 持有 runtime owner；Effect ManagedRuntime 候选管理内部任务/资源/Layer，而非双容器平行管理。浏览器客户端独立；CPU 重负载用有界可信 worker；经批准 Adapter 在独立受控子进程执行（OS 安全隔离仍需 ED06 实测）。DB 产品与驱动留单独决策；不得让同步数据库/大计算长时间占用宿主事件循环。若实际 H1/H3/H5 表明宿主资源干扰不可接受，或事务驱动需要独立线程/进程，则将**完整可信控制+事务协调所有者**迁至专属 worker/本地受信进程，保持 Promise/DTO 门面与相同业务契约；不随意把 fence 和事务拆成两个无共同线性化边界的服务。迁移前必须证明撤权顺序、可信 IPC、重启恢复及资源上限；不是无代价切换。

[历史进程内拓扑原图](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/STRUCTURE.md#2-首选运行拓扑与资源责任)；现行首选验证图见下方 J02-G。

图为运行时路径，不是 import 图；ReadPort/Broker 在受信 runtime 边界内，真正外部 I/O 仅获准操作。可信 worker 仅接收授权范围内、有 basis/fence、预算的不可变批量计算；返回结果必须在 owner 再检查，不能写权威数据库或自签 scope。Adapter 子进程无法用普通进程/worker/Node permission 宣称沙箱；没有真实 OS/宿主隔离证据仅按 ED06 信任策略允许已审代码，不可信路径 blocked。无全局 always-on 产品承诺：关闭 UI 不停止后台，宿主停止则默认停止。source/profile/partition instance 之间资源隔离，复用共享不可变制品，不能共享 cursor/可变授权缓存。scope 是生命周期而非 ACL。

启动：composition → 验证配置/锁定制品 → 恢复事务/guard/epoch/generation/receipt → 检查真实身份权限 → 恢复各 source scheduler / perception cursor / due queue → 开放授权 facade；源失败局部降级，其余独立继续。停止：停止新 admission、阻断旧 scope/交付 → 停止来源调度和订阅 → cancel/等待或有界 drain → 未合作 executor 受控终止并核实 commit receipt → flush 必需持久状态 → dispose Effect scope → Cordis 解除剩余注册；状态机及实测超时留详细设计。宿主已知撤权首先立即堵住本地 delivery/admission；可信 fence 更新与 commit 在同线性化协调下竞争；成功撤权仅在必要持久更新已证后确认，失败保持 fail closed；迁移进程时不能声称异步消息传递本身使远端立即撤权。实际获准数据以 CTX/C08 判断，不能用 Effect cancellation 代替权限或确认事务结果。

### 4. 实际纵向调用与开放边界

```mermaid
sequenceDiagram
 participant S as Source
 participant X as Adapter executor
 participant R as Runtime
 participant A as Authorization / transaction owner
 participant C as Authorized Context
 participant P as Perception
 participant U as UI / Agent facade
 R->>A: Authorize run and mint current fence
 R->>X: Approved read/mapping unit
 X->>R: Approved operation via ReadPort
 R->>S: Brokered read
 S-->>R: Observation
 R-->>X: Allowed observation
 X-->>R: Mapping candidates
 R->>A: Validate and commit unit with fence
 A-->>R: Durable receipt + change
 R->>C: Wakeup / read authorized journal
 C->>P: Authorized basis + affected dependencies
 P->>A: CAS observation / receipt / cursor
 A-->>P: Committed result
 U->>C: Read or subscribe with verified caller
 C-->>U: Authorized view / delta
 Note over U,C: Agent destination check is separate from local UI
```

公开接口仅提供 CTX/PER 已确认 query/resolve/traverse/evidence/subscribe、binding、feedback 及明确查看 receipt；并沿 §9 提供授权 Presentation/Locator 注册与渲染能力候选。外部调用传 DTO/Result/AsyncIterable；可信入口核实身份和目的地并创建内部 scope，不能让模块从 JSON 自报权限。模块注册 UI 贡献不授予业务数据读取，专业模块不需要经过 Atlas；Agent 模型获得的 tool output 独立最小化及目的地判定，UI live data 不写入未知保留的会话历史。当前不暴露任意 SQL、原始 journal、通用 execute 或动态代码注册。后续关联新领域、操作/审批及 workflow 需新增相应领域契约并审查，非此次工程授权。

### 5. 既有工程复用、验证与未决

已核对基准仓库 tree 与 [ADR0001](../../adr/0001-sim03-production-stack.md)：现有 src/sim03/runtime.ts 含 node:sqlite DatabaseSync、AdapterRuntime/Sim03Runtime；connector.ts 管 HTTP 及源类型、adapter.ts 有 mapSource/snapshot/Ajv；src/sim04/runtime.ts 直接复用 sim03 runtime/connector，rules.ts 持异构企业映射。现有测试 oracle 独立保留，已验收切片与在途任务不重写或移动。可审计复用 connector/mapping/schema 验证、事务和回归数据，逐项检查正式 C08/SEM/PER/CTX 的差异，不能把现有模拟结构当生产最终架构。上述候选目录未创建；原 A 的逻辑 DAG 已执行拓扑验证，B 的物理包与内部依赖仍须落实实际静态检查，未执行代码或宿主实验。

未决：Effect A/B H1–H4 对照（§12），真实 DSH client/build/peer 兼容、业务权限送达与隔离，数据库单独选型（驱动、事务、迁移、日志、恢复），本地运行拓扑性能 H3/H5。若 Effect 不满足条件，只更改 runtime 实现与组合层，不改纯 core/SDK/DTO；若 TanStack 未证收益则不引入。TD-02 有包/依赖/责任证据，TD-03/04 部分接口和运行时序，TD-05/06 后续以现有 oracle/反例补细节，TD-07 领域优先软件组织方向已确认，仍需收敛数据库、关键接口及实证分支，TD-08 待详细设计及最终交接；不宣称理论完成、工程 Ready 或改变授权。下一轮集中完成数据库选型、核心类型/端口、实际提交/授权/感知调用链及失败恢复；局部可逆文件名由 Codex 实施。

### 6. DD01–09 联合结构复审与可执行依赖约束（Proposed refinement，2026-12-09）

基准 [0c513d6](https://github.com/LordVenatagon/dsh-worknerve/commit/0c513d6181eb3c26658cb3a3d915e28f090fbb42)，重新读 GOV-002/003、§13–22 与实际 main tree、package.json、tsconfig.json、src/sim03/04 五个源码。TD02/03/07/08 部分证据。§13 B 的已确认方向保留；本节补充在 DD01–09 细化之后暴露的端口所有权、编译边界及可执行依赖规则，不替代领域权威、冻结协议/Atlas、FR/P2/EP 或当前授权。用户要求继续不等于确认本节新增重大具体设计。

#### 6.1 零基反向审查及物理边界

GOV-003 比较传统横向层（业务规则分散）、按域独立服务（本地资源及跨服务原子性/撤权/恢复成本）、一切插件化（权威分散、运行和安全边界难以验证）、已确认 B（纵向领域内聚+窄物理包）。当前已确认 Connected Perception 目标及单企业本地优先场景下 B 仍首选；并非否认其他架构可行，不以现有模拟代码或改动量为理由。未来真实独立发布、安全隔离、资源或不同宿主需求出现时再按 GOV-003 复审。保持 §13 文件树：worknerve 内四个 kernels（data/transaction/authorization/reactive）、六个 domains（adapter/context/perception/binding/integration/evolution）、capabilities/runtime/infrastructure/composition；contracts、adapter-sdk、adapter-executor、public-adapters/<platform>、presentation、dsh-plugin 分物理边界。public-adapters 是若干实际平台工程集合，不是强制单一包。Data/Transaction 共享可信原子提交，Integration/Evolution 分所有权不拆服务，Atlas 留在 presentation/feature，不另建业务内核，产品 Skill 归 dsh-plugin native provider + 原领域 owner，不新建 Skill engine。未来系统资源、任务工作台、专业 Fork 等不预建空模块。逻辑领域、代码目录、npm 包、进程及信任边界独立决策。

物理源码 DAG 的细化（箭头为 import，宿主入口及第三方依赖另列，不是运行拓扑）：

```mermaid
flowchart TD
 B[dsh-plugin backend] --> W[worknerve public facade]
 U[dsh-plugin client] --> P[presentation]
 B --> C[contracts]
 U --> C
 W --> C
 W --> S[adapter-sdk]
 P --> C
 E[adapter-executor] --> S
 E --> C
 A[public adapter artifact] --> S
 S --> C
```

worknerve→SDK 仅契约/可信可复用纯能力，不能把企业 artifact import 到可信进程；dsh-plugin client 与 backend 独立 entry、构建目标及可达依赖图，禁止 client bundle 经 barrel/type alias/dynamic import 引入 backend 或 Node secrets/storage。DSH host 真实模块仅 dsh-plugin 适配层导入；worknerve 通过 host ports 接收真实宿主身份/事件/交付能力。外部 Adapter 依 SDK 精确版本，contracts canonical 唯一 Schema 仍 §13/1.1 原件，不复制成另一权威；不将内部 VerifiedReadScope、fence、transaction handle、秘密或 domain repository 导出。浏览器与 SDK 仅消费所需子路径，DTO 不等于授权。


##### Phase III J02 总体架构反向收敛（2026-12-09；Proposed / 待用户确认）

基准 `d0883c8e270be7ef6220f7c04fec07e813d98eaf`；复核 GOV-002/003、产品路线、§1/4/12/13、DD01–09 与 J01 合流记录。目标 TD02/03/04/07。重新以业务认知的持续维护、可信事实、最小授权、个人感知、人/Agent 消费及核实演进六项能力反推目标结构，而非按现有代码或 DD 数量划分服务。比较横向层、独立领域服务、全插件化、纵向领域模块化单体：仍推荐已确认 B。领域所有权独立，物理部署不按领域拆分；共享短事务和权限线性化避免分布式一致性成本，外部 Adapter 单独扩展。当前仅 Connected Perception；后续第一大版本系统知识/任务/执行按真实能力增加 owner，不预建通用工作流、知识平台或空模块。

| 决策 | 推荐目标（候选细化，不自动生效） | 不可省略的行为 / 反例 |
| --- | --- | --- |
| J02-A 六领域 | Integration（已批准制品/实例/生命周期），Adapter（采集、映射执行、checkpoint/coverage），Context（授权事实/关系/证据读取），Perception（个人策略、影响、观察、交付意图），Binding（业务范围/会话归因），Evolution（反馈 case/核实/修正协调）保持各自 owner；同一个 worknerve 可信 package。Integration/Evolution 可共享同一工程责任组，不合并其审批与事实修复状态。 | 安装成功不能关闭修复；Agent 成功不改企业事实；Context 不拥有业务事实；关闭 Atlas 不影响获准后台。 |
| J02-B Data/Transaction | Data 是事实、稳定身份、关系、证据、正式 occurrence owner；Transaction 作为其共享可信提交机制而非独立业务内核/服务/通用事务框架。目录可保留 kernels/transaction 作为内部机制；只实现当前 fence/basis CAS、类型化静态原子组、receipt/journal 与故障恢复；其他 owner 仍拥有自己的合法记录。 | 不给普通 application SQL/DB handle/任意回调权限；不得事实先写、checkpoint 后异步补；重复 attempt/digest 正确核实回执；不允许 fence 与提交分裂。 |
| J02-C Authorization | 独立薄授权内核，保留可信 identity/proof、grant/policy、scope、fence/guard 协调及分边界 PEP；与 Data/Transaction 同一可信线性化 owner，非全功能 IAM。 | 源 ACL、获准制品、采集、读取、模型交付按适用条件判定，不将任一层许可视为全权；UI-only 与模型 history 不混；已知撤权立即关闭本地 admission/delivery。 |
| J02-D Reactive | 保留有界可靠变化协调机制，而非通用业务响应式计算图框架：提交日志 + 依赖/dirty generation + 有界调度/due + 受信提交重验。Context/Perception 各拥有 evaluator、结果及消费进度，静态装配已知 evaluator。初始允许精确性较低的保守失效（仍须正确、有界、不泄漏），按 H5 证据增量优化；不预建动态 DAG DSL、任意事件工作流、通用 materialized view 引擎。 | durable journal/义务不丢；wake 可合并而 occurrence 不吞；空查询负依赖/授权/知识/时间变化仍能使受影响结果失效；增量与独立全量 oracle 等价；输出不可无条件自激。 |
| J02-E Runtime | 原候选为原生优先；本轮 §12 现行技术基线修订推荐 Effect 4 稳定核心优先验证，Promise/AbortSignal 为公共边界及原生对照，不要求纯领域/SDK 绑定 Effect 类型，不自研同类框架；TanStack DB 仅获准可重建纯集合计算。两者按 H3/H5 实证，修订待确认。 | 取消不是撤权或提交失败证明；外部调用不占用短事务；重启不丢消费义务；宿主停止、卸载、在途任务有明确退出；局部库替换不得改 C08/CTX/PER。 |
| J02-F Capability/Host | 静态类型化业务门面、受信宿主入口及当前授权复查；不建动态 service locator、全能 event bus、第二 RPC/Agent 框架或通用插件市场。DSH-native 深度融合只在 host adapter/装配层，Atlas 与专业空间只消费合法 DTO/命令/locator。 | 客户端/SDK 无 DB、内部授权 handle、私有 journal；未知宿主能力不能假定真实 caller、实际目的地或 delivery receipt；Agent 与 UI 各自独立授权。 |
| J02-G 运行拓扑 | 将 DD01 的 DSH 管理独立可信业务进程提升为首选验证候选（相对 §13.2 历史进程内首选），单一业务 composition root 和单一事务协调所有者；DSH plugin 管 supervisor/native bridge，不成为第二个业务容器。进程内为备选，仅在实际宿主/资源/安全满足时选择。最终选择依 H1/H2/H3/H5。 | UI 关闭不停止已获准后台；子进程退出/旧连接/宿主重载 fail closed；同一数据目录不得同时有两活跃业务 owner；宿主已知撤权立即断本地交付，业务进程持久 fence 与提交同序，确认前不声称全局撤权完成。进程隔离不等于恶意代码沙箱。 |

```mermaid
flowchart TD
 subgraph HOST[DSH host]
  GW[Native caller and delivery gateway]
  SUP[Plugin supervisor and native bridge]
  AG[Native Agent / Session / Jobs]
 end
 subgraph CLIENT[Presentation]
  UI[Atlas and professional spaces]
 end
 subgraph CORE[One trusted WorkNerve business runtime]
  CAP[Typed capability facade / authorized composition]
  IN[Integration]
  AD[Adapter]
  CT[Context]
  PE[Perception]
  BI[Binding]
  EV[Evolution]
  AUTH[Authorization / fence / knowledge guard coordination]
  DATA[Data / owned repositories / one short transaction coordinator]
  RE[Reactive change / dirty / due coordination]
  R[Bounded runtime primitives]
  DB[(SQLite candidate)]
  CAP --> CT
  CAP --> PE
  CAP --> BI
  CAP --> IN
  CAP --> EV
  IN --> AD
  AD --> DATA
  CT --> DATA
  CT --> PE
  BI --> DATA
  PE --> DATA
  EV --> IN
  EV --> AUTH
  AUTH --> DATA
  DATA --> DB
  DATA --> RE
  RE --> PE
  RE --> CT
  R -. lifecycle / bounded execution .-> AD
  R -. lifecycle / bounded execution .-> RE
 end
 subgraph EX[Separate controlled Adapter execution]
  X[Executor / exact artifact / narrow SDK]
 end
 UI <-->|authorized view and command| GW
 AG <-->|native evidence and permitted delivery| GW
 SUP -->|manage lifecycle / private authenticated transport| CAP
 GW <-->|verified caller / actual destination / receipts| CAP
 AD <-->|controlled request and result| X
 AD -->|trusted broker / approved source operation| SRC[Enterprise source]
```

图表示运行协作与所有权（Context→Perception 是授权读取流，不是 Context import Perception），非源码依赖图；无新增物理服务。Host 的受信启动/连接身份、实例代次、消息界限、资源限制和退出回收必须实证。进程内备选不需要重新定义业务契约，仍需证明 Agent 持续输出下性能、事务/撤权及资源隔离；专属 worker 只作为可证可信计算或整体 owner 替代候选，不能随意拆 DB writer。未证真实隔离的生成 Adapter 路径不得启用，#10 原独立环境与 SDK 冻结不变。

**源码依赖收敛**：继续以 §13.6.1–3 既有物理与内部 DAG 为准。逻辑调用不等于 import：Context 基础读→Perception evaluator 输入，capabilities 组合二者已提交获准结果；Evolution 通过窄 owner command/receipt 协作；Transaction 不 import domain；Reactive 不 import evaluator；DSH plugin backend 只 import contracts/公开 facade（进程内备选另使用受信启动入口），独立进程启动入口由 worknerve 自己拥有；客户端只依 presentation/contracts。包 exports 与 CI 依赖检查不是运行时安全边界。J02 手写分类图 20 节点/39 边 DFS 无环仅为静态候选结构检查（实际源码、barrel/alias/bundle/动态加载尚待 M1 验证）。业务核心不预建多渲染器或通用插件；Atlas 可通过 synthetic authorized view 与内核并行，最终 J03 核定同一基准、撤权、定位及回执。

**源码复核与适用边界**：本轮实际复读 §1 固定 [Actual Budget mutators](https://github.com/actualbudget/actual/blob/44146e8124454362f589a9dcb8d03440f7bb8e30/packages/loot-core/src/server/mutators.ts#L42-L125)（blob 6528149a570a845f7c6e5273aacc37bb3026dd72）串行 mutator 与 drain；[Backstage ServiceRegistry](https://github.com/backstage/backstage/blob/82bab42cc2b5a71886d2530332d30be34aeb750e/packages/backend-app-api/src/wiring/ServiceRegistry.ts) root/plugin service factories（blob ca581acc74665230043caac660a7c69e16454402）；[VSCode extensionHostKind](https://github.com/microsoft/vscode/blob/23b94fbe23629aac2378d692c7e7d6f698ac19fb/src/vs/workbench/services/extensions/common/extensionHostKind.ts) local process/worker/remote（blob 9557a9d8ad7be93f8b85432d7c7e1f82aee21a22）；[DSH Scope](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/core/scope/src/index.ts) 路由身份与 parent cycle check（blob ef64440ac4c4aa579cc95898a467a91ff76bc4c3）。新增 [Home Assistant update coordinator](https://github.com/home-assistant/core/blob/5659b365632c2dcce69ae6465aa7f988c10fd0ef/homeassistant/helpers/update_coordinator.py#L498-L678)（blob 22f11735b3c15f7503e7597863785b7496f72059）refresh/cancel/finally/listener 与 success 状态机制；[取消导致订阅未通知的实际问题](https://github.com/home-assistant/core/issues/184529) 说明必须把失败/取消/状态变化通知纳入反例，不复制内存 refresh 机制为可靠业务日志。[SQLite isolation](https://sqlite.org/isolation.html) 和 [WAL](https://www.sqlite.org/wal.html) 支持单 writer 与 snapshot 读的结构理由，不证明特定驱动/目标性能。复用成熟机制而非引入上述整套框架；未安装依赖、复制代码或执行 benchmark，实际依赖许可、供应链、目标环境需独立准入。

**J02 退出边界**：建议确认 A–G 的结构方向（G 为验证优先级而非最终部署批准），不改变 C08/rc.2/PER/CTX/FR/P2/EP、原理论退出、任务授权。J03 必须把唯一可信控制/guard、静态原子组、ReadUnitKey、basis/dirty/journal、组合视图、回执及有限门槛契约落到 XCON01–30 实际调用；J04 将 H1–5 映射新骨架候选与合流而非恢复 #17–20/#24–26；J05 复核独立验证和 TD 项。J01 历史图表/领域全量逐项核验尚开放，未运行真实 DSH/Windows/DB/浏览器、图渲染或独立 Agent，不标记 Theory Complete 或 Task Ready。

#### 6.2 联合内部 DAG：运行时双向协作不是源码循环

从 DD01–09 的接口/目录反查，至少三处需显式约束：
- Data/Authorization 与 Transaction：DD01 的 commitObservation/commitCorrection 示例若让共享 transaction 直接 import perception/evolution 的 domain/application，就会形成 kernel→domain→kernel。建议保留通用短事务/线性化/fence/receipt 机制；具体 read unit、observation、correction 的业务命令及校验属于其原 owner，窄事务端口放消费者/命令所有者，可信 infrastructure/composition 绑定具体事务实现。跨域原子组以已声明、类型化、受信组合实现，复用同一 owner、连接与 CAS，不让任意调用方提交 SQL 或动态 handler，也不要求各领域各自 commit。共享 transaction 不 import 高层 use case；其低层原子能力与当前 control fence 的最小记录/契约归 kernel model/ports，授权策略应用服务不被事务执行器反向导入。DD01 接口示例表达行为，不应当成单个 kernel 必须拥有全部 domain types 的固定 ABI。真实 fence 与事务同一线性化要求保持，跨进程需原验证。
- Context/Perception/Reactive：Context 提供授权事实、关系、证据及基础查询；Perception 通过其消费者 owned authorized read port 读取 Context，不要求 Context import Perception。若 UI/Agent 需要综合 DTO，在可信 capabilities/owner composition 对一致 basis 进行联合读取或合法 projection；Perception 结果写回其专属 owner/journal，Reactive 只接收 typed invalidation/注册 evaluator，不 import 业务领域。禁止 Context→Perception→Context 以及通用事件 listener 内隐写入另一个权威。不是强制所有 context DTO 只含基础事实，原 CTX/PER 已确认消费契约仍有效；综合输出必须满足授权/新旧基准一致性，未可证时 invalidation/unknown，不强行拼装。
- Integration/Adapter/Evolution 与 Binding/Host：Integration 拥有安装制品/实例 lifecycle，Adapter 读取获准 active artifact/generation 并执行采集，Evolution 通过 approved operation ports 触发修正候选、验证、精确批准及升级，不直接改 Adapter checkpoint、Integration lifecycle 或 Perception profile。Binding 通过 trusted host ports 获取 DSH session/activity，不 import dsh-plugin；反馈与个人偏好分别路由其 owner。消费者定义最小所需端口，provider 的公开行为仍归 provider；composition 注入实现而非另造通用业务总线/协议。type-only import 亦须检查跨域方向，不靠 barrel 文件隐藏循环。跨领域若需复用共享纯 value type，引用真实 owner 的窄叶级 contract，只有确属共同语义才抽取至 kernel model/contracts，禁止随意建 common/utils 垃圾桶。

```mermaid
flowchart TD
 ROOT[composition] --> CAP[capabilities]
 ROOT --> KA[kernel application]
 ROOT --> DA[domain application]
 ROOT --> INF[infrastructure implementations]
 ROOT --> RI[runtime implementations]
 CAP --> DA
 CAP --> KP[kernel ports]
 CAP --> C[contracts]
 DA --> DP[domain ports]
 DA --> DM[domain model]
 DA --> KP
 DA --> RP[runtime ports]
 KA --> KP
 KA --> KM[kernel model]
 KA --> RP
 INF --> DP
 INF --> KP
 INF --> RP
 RI --> RP
 DP --> DM
 DP --> KP
 DP --> C
 DM --> KM
 DM --> C
 KP --> KM
 KM --> C
```

该 DAG 按类别是允许方向而非每节点必依赖全部节点；同域内部仍禁止文件循环，kernel model/ports 也要满足叶级依赖（相互引用共同值类型应从实际 owner 共享纯模型，不以图省略循环）。composition 是装配入口，不持业务规则或第二套流程状态。runtime ports 是共享时钟、任务、队列、取消等框架中立接缝；Effect 等具体机制在 runtime implementation，应用可按 §12/13 真实证据使用 Effect bridge，纯 domain 不接触 Effect/IO/DSH/React。基础设施可依赖外部 driver/SDK 与必要可信纯模型，不能 import application/composition；上层调用依赖接口，不依赖具体实现。§13 原内部图为原则级，本图明确端口、实现与组合层，不取消原原则。两个候选类别 DAG 已用 JS DFS 拓扑检查（8 个物理角色、12 个内部类别，无环）；这是手写候选图的静态检查，不是扫描未来生产源码，更不证明实际构建/运行或安全。

##### 6.2.1 三处结构风险的具体软件实现（Accepted direction，2026-12-09）

基准 [cf45711](https://github.com/LordVenatagon/dsh-worknerve/commit/cf457117f12df02cb8ff21ad364a12703523c475)。用户要求明确如何解决三处关键结构风险，随后明确回复“可以”，确认 A/B/C 三种结构解决方向；实际端口、事务/依赖实现及工程验证仍开放，不授予工程权限。本节细化 §6.2 的内部装配方式，复用 DD01–08/C08/PER/CTX/ED07，依据 §1 已审 Actual Budget 领域 handler/mutators、Backstage 服务依赖装配、§7/16 响应式依赖机制。不是新的公有协议、业务语义或工程授权。以下 TypeScript 名称仅示意私有端口；实际类型沿各 owner 现有契约，不重复定义。

**A. 事务内容与事务机制分离。** 采用领域事务端口 + 唯一可信事务协调器 + 静态装配的具体原子操作组。领域 application 拥有业务命令及校验；消费者只接受其有权执行的窄端口。原 DD01 TrustedTransactionPort 的 commitReadUnit/commitObservation/commitCorrection 是行为清单，不要求通用 kernel import 全部领域类型。具体端口分别归 adapter/perception/evolution（纠偏协调调用原事实 owner，非赋予直接写权限）；Data/Authorization 继续拥有自己的合法 mutation。共享 transaction 仅理解低层 admission、共同线性化与当前 fence、basis/CAS、原子事务、receipt、journal、恢复，不认识部署、风险、企业知识等业务语义。

```ts
// domains/perception/ports/commit.ts (private)
interface PerceptionCommitPort {
  commitObservation(update: VerifiedObservationUpdate):
    Promise<Result<ObservationReceipt>>;
}
// Composition binds one implementation of the port to the same
// trusted transaction owner used by all other domain commits.
// No DB handle / raw SQL / arbitrary transaction callback is exported.
```

可信 infrastructure 中每类端口的适配实现，以静态已声明的原子操作组执行各 owner 的窄 repository mutation；不得让普通领域应用任意写其他领域表。Adapter 合法 read unit 原子写入事实、证据、事件、checkpoint、覆盖、必要 invalidation、receipt 和 journal；Perception 原子写自身 observation/episode、receipt/intent/cursor/due；已批准 correction 按 C08/ED07 提交必要修订与 guard/basis，不能推进源 checkpoint 或伪造真实业务 occurrence。一个事务所有者持同一连接/线性化边界，不是每个 repository 自行 BEGIN/COMMIT；不会靠通用 SQL、动态插件 handler 或跨域异步事件拼出原子性。长网络/模型/计算在事务外，事务内再校验当前 fence、全部相关 basis 及约束；已知撤权即时关 delivery/admission，持久 fence 与写入按 DD02 同协调边界排序。相同 request ID+digest 在当前授权下查原 receipt；异 digest conflict；unknown outcome 先核实 receipt，不盲重试；rollback 不能推进 checkpoint。示意：

```mermaid
sequenceDiagram
 participant A as Domain application
 participant P as Owned typed commit port / adapter
 participant T as Shared trusted transaction owner
 participant S as Owned repositories on one connection
 A->>P: Verified domain update + basis
 P->>T: Declared atomic operation group
 T->>T: Admission / current authorization / receipt lookup
 T->>S: Begin, recheck fence / relevant CAS, apply group
 alt all valid
 S->>S: Facts or owned state + checkpoint/receipt/journal as applicable
 T->>S: Commit
 T-->>A: Proven receipt
 else stale or failed
 T->>S: Rollback
 T-->>A: Conflict / failure / unknown as evidenced
 end
```

**B. Context、Perception、Reactive：基础读单向依赖、变化单向传播、组合消费。** Context 提供已授权事实/关系/证据的 snapshot 与 change basis；Perception 定义它需要的窄输入端口，由 composition 注入 Context 实现。Reactive 依已有 DD03 evaluator registry/dependency index、持久 journal 和 due queue 发现受影响依赖，不 import 任一业务 evaluator 的实现；只有注册的 evaluator owner 可以写自身结果。Context 不调用 Perception，Perception 不改事实；capabilities 组合 Context 基础视图和 Perception 输出，满足同一合法查询的可证相容 basis、当前 fence/guard、profile/规则版本及相关依赖，不能仅比较两个整数 revision 或强制不同来源版本相等。基准不兼容则相关感知标 pending/unknown 或合法明确 stale（只有仍有可证授权且策略允许）；已知撤权清除，不能显示旧风险。正常上下文/事实的独立合法部分可继续，不等待全部派生任务。

```ts
// domains/perception/ports/input.ts (private)
interface PerceptionInputPort {
  read(scope: VerifiedReadScope, query: ApprovedPerceptionQuery):
    Promise<Result<AuthorizedEvaluationInput>>;
}
// input carries DD03/DD06 basis and authorized dependency evidence;
// composition supplies adapter over the existing ContextReadPort.
// No source facts, profile or permission can be invented by the evaluator.
```

```mermaid
flowchart TD
 S[Source fact commit] --> J[Durable change journal]
 J --> R[Reactive dependency invalidation]
 R --> E[Registered perception evaluation]
 C[Context authorized facts and relations] --> E
 E --> P[Perception owned result / receipt / cursor]
 P --> K[Authorized combined view capability]
 C --> K
 K --> U[Atlas or authorized Agent delivery]
 P -->|perception view invalidation only| V[Relevant view consumers]
 V --> U
```

区分 source business occurrence、committed change/wakeup、perception signal/receipt、UI redraw；它们不是一套可任意触发业务的通用事件。感知写入导致其观察消费者更新，不自动让 Context 重算事实或触发相同 evaluator；只有实际声明且变化的依赖（含个人 profile/seen/时间阈值适用依赖）才使相关计算失效，禁止由输出 revision 或 UI render 无条件自触发。Reactive 图须验证评价依赖的无环/有界处理、稳定键/版本及幂等消费；wake 可合并，业务事件及消费水位不得静默丢弃。示例：R-101 改期触发真实提交→Context 合法基础变化→依赖求值→Perception CAS 自身结果→一致授权视图；计算期间又改期或撤权，旧结果拒绝，按新基准重算或阻断。正常增量结果与相同授权 basis 的全量 oracle 等价。无模型、无 UI 时允许的后台仍运行。

**C. Integration/Adapter/Evolution：以领域命令及持久回执协作，不能互改状态。** Integration 拥有 catalog/exact artifact、安装、身份核实及实例 lifecycle；Adapter 拥有 collection、运行健康、mapping、checkpoint/coverage；Evolution 拥有反馈、影响、核实、修正协调及闭环证据。Authorization/C08 拥有许可、guard/fence；Data 拥有事实。Evolution 可调用获准的验证、安装/升级、纠偏、实例验证等 owner application ports，但不能直接修改它们的表、active digest、checkpoint 或 grant。普通协作经窄的 owner 命令和 receipt，允许消费者 owned port 注入 provider 实现；同步调用表达明确意图，持久 change journal 通知已发生事实并触发适用失效，不能以事件到达推断批准。Evolution application 保存原 ED07 case/attempt 与相关 owner operation refs；Composition 仅组装接口，不拥有业务流程或再建通用 workflow engine。长时审批、外部验证及部署不在一个 DB transaction 内；仅当前必须原子的 guard/activation/basis 等本地组按 C08 同 owner 短事务提交。

```mermaid
sequenceDiagram
 participant E as Evolution case owner
 participant G as Authorization / C08 guard
 participant V as Independent Validator and authorized maintainer
 participant I as Integration lifecycle owner
 participant A as Adapter Runtime
 participant D as Data / Transaction
 E->>G: Verified defect, authorized affected guard
 G-->>A: Block affected old admission / delivery
 E->>V: Candidate + exact artifact / independent validation
 V-->>E: Verified report and exact approval reference
 E->>I: Approved release / upgrade request
 I->>I: Verify exact digest, trust, current approval / journal
 I-->>A: Current approved generation (per C08)
 A->>D: Verified correction / replay or fresh read as applicable
 D-->>A: Durable actual correction / validation evidence
 A-->>E: Authorized instance closure evidence
 E->>G: Conditional guard resolution via owner
 G-->>E: Current verified basis / closure receipt
 Note over E,G: Install success is not proof of repair
```

上述是已核实语义错误的例子，不是每条普通反馈立即停用。已核实且影响正式输出的错误按 ED07/C08 精确隔离；部分独立能力继续。候选未经独立验证和精确批准不可激活；安装成功不等于已修复，受影响输出 guard 仍关闭直至当前批准版本、纠偏实际回执、授权及 closure basis 均可证。重启按各 owner journal/receipt 重新核验；未知结果先查原 operation，拒绝重复激活/副作用；升级失败保留 guard，不恢复已知错误，只有经验证的安全路径可恢复，否则继续隔离。U 的修复证据不关闭 V 的未修复实例。个人感知偏好走 Perception，不触发企业语义修订。

**最小独立验收与风险。** A：纯 kernel 不 import domain，模拟写入在事实/checkpoint 中间故障时均回滚、已知撤权竞态拒绝迟到交付、lost receipt 重查无重复；B：Context/Perception 无源码环，固定改期与并发更改/撤权时合并视图基准合法，感知提交不会无限自激，增量与全量 oracle 等价；C：未批准候选无法改变 active generation，安装成功但纠偏未验证仍隔离，U/V 独立闭环，重启无盲重放。复用既有 C08、PER、CTX、ED07 和 FR08/09/11 测试，不新增发布门槛。实际 TypeScript 端口命名、具体事务实现与安全宿主/隔离、计算依赖及恢复需工程验证；本轮仅静态候选，未运行测试、真实宿主/DB 或独立 Agent，不声明通过，三种机制方向已获确认；实际工程验证及跨模块契约整体审查仍开放。


#### 6.3 代码门禁及成熟机制对照

参考已审 §1 Backstage root/plugin service dependency/cycle、Actual Budget 领域 handler/统一 mutators、VSCode 装配；本轮查阅 2026-12-09 [TypeScript Project References](https://www.typescriptlang.org/docs/handbook/project-references.html) 的 composite/build 分组件检查、[pnpm workspace protocol](https://pnpm.io/workspaces/) 的本地明确依赖、[Node v24 package exports](https://nodejs.org/download/release/v24.22.3/docs/api/packages.html) 的 public entry/subpath（明确不是强安全隔离）、[dependency-cruiser rule reference](https://github.com/sverweij/dependency-cruiser/blob/main/doc/rules-reference.md) 的禁止依赖与 folder/module cycle。借鉴机制而非引入大型框架。候选落地：pnpm workspace 显式 workspace 依赖 + package exports allowlist + 分 client/server TypeScript 构建目标；实际 build 与原 Node direct TS noEmit 切片并存直到验证；project references 只在正式编译边界需要时采用，不能直接套当前 noEmit 配置。架构 lint 可选择 dependency-cruiser（版本/许可/离线依赖闭包待核实）或足够的 TS AST/import graph 实现，由 Codex 在授权时选择；不是批准安装。CI 应从真实源码、package manifests、resolved aliases 和 bundle/entry 检查，而非仅检查目录名；至少禁止以下反例：

| 反例 | 独立预期 |
| --- | --- |
| presentation import worknerve 或 dsh-plugin/backend，哪怕 indirect/type-only | 静态拒绝；实际 client bundle 无 Node DB/凭据/后端实现 |
| SDK/企业 Adapter/executor import worknerve private file | 静态拒绝；制品、进程与 ReadPort 实际隔离另外验证，exports 不是 sandbox |
| kernel transaction import perception application / domain import sqlite or Effect | 拒绝；纯 domain 独立编译测试 |
| context 与 perception 互 import 或通过 barrel 间接循环 | resolved graph 拒绝 module/folder 环；组合 port 注入保留真实调用 |
| application import concrete infra / runtime import domain application | 拒绝；通过 ports + composition 装配 |
| 新建手工可编辑 canonical schema 与原件竞争 | schema hash/生成一致性和原 rc.2 compatibility oracle 拒绝 |
| 生产包依赖 tests、reference 实现或 simulator | 拒绝（明确 canonical schema 构建输入与只读资产例外）；独立 oracle 不从被测规则生成 |

静态门禁只是源码结构质量条件，不等于 FR08 或真实权限。动态加载、OS 文件/进程权限、native gateway、secret access、IPC 与撤权需要实际独立负例。架构 lint 使用明确的正/负 fixture、解析真实路径并覆盖别名、re-export、dynamic import literal；无法静态解析的动态路径限制在受控 approved artifact loader 并单独审查，不靠字符串正则冒充完整安全保证。命令名/工具版本留工程实施；不修改在途 #28 治理门禁或 #29 独立实验环境授权。

#### 6.4 实际源码承接（静态事实；迁移授权与顺序下一轮单审）

历史资料：旧 SIM 源码审计保留为参考，正式 main 已按 J04 B.2 重组，不以旧源码决定目标结构。原完整段落、图源、示例及依据见[固定版本](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/STRUCTURE.md#64-实际源码承接静态事实迁移授权与顺序下一轮单审)；不作为当前并行实施方案。

#### 6.5 跨模块接口与数据契约一致性审查（启动 / Proposed，2026-12-09）

接续 §6.2.1 已确认 A/B/C、DD08 §2.5 V1 只记录（不增加运行控制依赖）。本轮进入联合审查第二阶段，不宣称审查结束。实读 GOV-002/003 blob 84936e2、C08/T02-INTEGRATION-CONTRACT.md、SEM blob da615a6、CTX blob 432123b、PER blob 2b9649b、INTEGRATION-LIFECYCLE blob 839b4be、DD01–09 接口及结构。冻结 rc.2、Atlas/P2/EP 与现行 C01–08；T05/T06 状态及当前优先交付/工程授权不变。先统一四类边界的语义/owner，再逐条走真实业务链并验证。合同权威顺序沿 T02 §1–2；下表是内部调用约束候选，不复制/替换公共 schema。

| 边界 | 权威 / 输入输出 | 必须拒绝的混淆 |
| --- | --- | --- |
| Adapter acquisition → Data/Transaction | ED01/05 ValidatedReadUnit + C08/CommitBasis；原子事实/证据/coverage/checkpoint/receipt/journal | 采集成功不等提交成功；未获准/过期 epoch/generation/guard、错误连续性拒绝 |
| Auth → Context/Perception/Binding/Delivery | DD02 私有 VerifiedCaller/VerifiedReadScope、assertCurrent/DeliveryGate；外部仅 DTO，重新验证 | scope 不是可序列化 token 或 TS brand；unknown deny；已合法历史不等当前交付许可 |
| Data journal → Reactive → Context/Perception | C08/PER occurrence、VerifiedInvalidation、EvaluationBasis 依赖向量、DD03 CAS | journal 唤醒非业务事件，内部 revision 非授权视图 revision；不能只比较一个数字 |
| Context + Perception → Capability/UI/Agent | DD04 ContextReadPort/§6.2.1 PerceptionInputPort、DD06 PerceptionPort；compatible basis，当前授权送达 | Context 不 import Perception，信号非事实，markSeen/dismiss 非业务状态变化 |
| Binding → native DSH | CTX-01C/02 verified session/turn/scope/actual model/destination；delivery receipt | 模型默认配置/自报非执行身份，绑定非权限；已送达历史不可保证召回 |
| Evolution → Integration/Adapter/Data | ED07 case/attempt 与 owner typed operations；ED06 exact artifact approval/activation，C08 guard/correction receipt | 候选非批准，安装非纠偏完成，Evolution 无直接写 owner 表能力 |
| Model evidence archive | DD08 §2.5 authorized passive observations + read-only local view | 不得用于 admission/Prompt/route/预算/Reactive 业务计算，不是可信业务事实或独立验收替代 |

首个审查重点：**统一身份/基准/错误词汇，不统一所有私有类型为万能 DTO**。区分稳定身份（SEM/rc.2 EntityRef/SourceRef）、授权隔离键（C08 partition）、版本栅栏（epoch/generation/guard）、事实/视图 revision（各自作用域）、输入依赖向量（DD03）、operation/attempt/receipt（owner）、业务 occurrence（PER）。DD01 CommitBasis 与 DD03 EvaluationBasis 是不同合法用途，不要求整数对齐，必须能证明实际依赖兼容。跨进程的输入为不可信 DTO；scope/receipt proof 由 owner 重建。复用 T02 Result/Failure 公共失败语义及安全裁剪（forbidden/unauthenticated、stale-fence、conflict、transient/unknown outcome、invalid-data、unsupported 等），私有错误可映射，不能把 unauthorized/unknown/partial 转为 []/false/成功。下一步按 R-101 改期→commit→journal→授权读取→感知→Atlas/Agent 逐项核对实际字段、时序、失败与重启，并重点检查跨 owner 读取的 basis 和 cursor/receipt 分离；之后审查纠偏/撤权并发和命令/订阅的统一边界。未完成全面接口核查/测试、迁移与任务授权，T-DoD 不标通过。

##### 6.5.1 第一轮：R-101 端到端变化、版本契约与并发（Proposed，2026-12-09）

基准 [0a2b6a3](https://github.com/LordVenatagon/dsh-worknerve/commit/0a2b6a34684e3d17991e3e5d441168590746da28)。复读 GOV-002/003 84936e2、T02/C08 27519f0 §2–5、PER 2b9649b PER-003/005/006、CTX 432123b CTX-04/05、DD01/03/04/05/06/07/09、冻结 schema 943f53f（EntityRef、SourceRef、Evidence、Resolution、Event、Snapshot、Delta 实际 required/properties）。不新增 schema 字段、不改已确认语义/门槛、授权或物理包。逻辑目标 TD03/04/05/06/07：贯穿各 owner 的契约收敛。复用 §6.2.1 A/B/C 已确认结构、§7/16 已审响应式机制；不引入跨域万能 DTO 或新总线。以下编号/日期/版本/键均为合成逻辑示例，不是实际 rc.2 payload 或真实企业数据。

**稳定身份、版本与确认凭据各归其 owner**

| 概念 | 示例 / 权威 | 比较域与行为 |
| --- | --- | --- |
| EntityRef | {namespaceId:"corp-a",type:"work.requirement",id:"R-101"} / SEM、rc.2 | 稳定身份；排期、规则、ACL、重启不改 ID；同名非同物 |
| SourceRef | {sourceInstanceId:"S-A",resourceType:"requirement",externalId:"101"} / SEM/C08 | revision 可附带但非身份，源版本只能按已验证源契约排序 |
| ReadUnitKey / checkpoint | U-A，cp40→cp41 / Adapter | 特定授权分区+实例+stream+capability+scope+cursor contract；独立于 view |
| accessEpoch/generation/guard | E7/G3/K5 / Authorization/C08 | 栅栏向量，不比较不同分区的数值大小；当前 admission、commit、delivery 重验 |
| commitId/receipt/journalSeq | C81/J81 / Data/Transaction | 内部持久提交与可靠变更顺序；非业务事件、非外部 view revision |
| occurrence | EV-1 / C08、PER-003 | 同一可信发生重投去重；18→20→18 两次发生；值相同不能据此去重 |
| authorized viewRevision | V12→V13 / Context | 只同一授权视图流可比较；不泄露内部/隐藏提交；外部 Delta 必须准确 baseRevision |
| dependencyBasis + dirtyGeneration | B1/D9 / Reactive + owner | 相关字段、旧/新 membership/空谓词、authority/quality、规则/Profile/seen、时间及当前 fence；不能只看 viewRevision |
| processed cursor / receipt | P81 / Perception | 独立消费域的已处理或持久义务前缀；不等 source checkpoint、UI apply、用户 seen 或 Agent delivery |
| prepared/delivery receipt | A9 / Context/Binding | 绑定 exact payload、scope、destination、dirtyGeneration、当前 fence 和被证明的 handoff；不等模型收到/理解 |

**正常链路**：R-101 当前开发中、提测计划从 12-18 改为 12-20（同一已核实业务日历/阶段里程碑；明确日期精度，不伪造具体时刻）。初始已授权 baseline V12、源 cp40、fence E7/G3/K5。源真实连续审计 event e1、当前排期事实与稳定 evidence、原前态可证；不能用 source snapshot 中任意日期差值无条件制造 occurrence。获准 Runtime 构造 ValidatedReadUnit（精确 artifact/profile/rule+read scope+expected checkpoint/basis），Data/Transaction owner 单事务 CAS 和持久写合法 Assertion/Resolution/证据/正式 Event、coverage、cp41、C81 receipt、J81 journal/必要 invalidation。Event 使用冻结 schema 所需字段（id/type/subject/occurredAt/observedAt/sourceRefs/detection/label 等），Delta.cause 归实际 business/knowledge 等现行协议分类，不新增 Event.cause 或改协议；确切 milestone/属性/语义映射沿 SEM/P2 与批准映射。断电/错误在事务前后按 DD01 receipt recovery，不能先更新 checkpoint 再补事件。

```mermaid
sequenceDiagram
 participant A as Adapter Runtime
 participant T as Data / Transaction
 participant R as Reactive
 participant C as Context
 participant P as Perception
 participant F as Capability facade
 participant U as Atlas
 participant H as DSH Host Bridge
 A->>T: verified read unit U-A / cp40 / exact basis
 T->>T: recheck fence, idempotency, CAS, atomic commit
 T-->>A: durable receipt C81 and cp41
 T-->>R: wake (durable J81 is authority)
 R->>C: read authorized current facts and relevant change cut
 C-->>P: consistent authorized input / dependencies / coverage
 P->>P: pure evaluate at fixed clock
 P->>T: owner commit observation / CAS all dependencies and progress
 T-->>P: observation receipt P81
 F->>C: authorized facts / current basis
 F->>P: derived result and evidence basis
 F->>F: verify relevant compatibility and current fence
 F-->>U: atomic authorized view / delta or resnapshot
 R-->>H: mark relevant authorized Context consumer dirty
 Note over H: no automatic model invocation
 H->>F: natural admitted step or explicit query
 F-->>H: bounded authorized context after delivery gate
```

R reads committed journal (wake is hint), preserves every distinct verified occurrence for PER eligibility, coalesces dirty targets for current state. Context reads an authorized coherent local cut and approved semantics, including relevant milestone refs, dependent task/role links, membership/absence and coverage; independent source freshness distinct. Capture/register/recheck under existing owner transaction or durable obligation guarantees no lost insertion or wake. Perception uses Context adapter port (§6.2.1 B) with a fixed EvaluationBasis (relevant dependency vector, fence, profile/policy/observation versions, dirtyGeneration, evaluatedAt); evaluates delay relevance/impact/next due/attention, not changing source facts. Role impact requires actual evidence, e.g. downstream 12-19 test prerequisite proven and no alternative; mere two-day delay is not proof of blocked/high risk or universal immediate notification. An eligible event may be shown once according to PER; baseline/history-only/expired not replayed. Commit of observation + episode/intent/receipt/due/dependency and processed prefix is atomic. New dirty prevents old result clearing it. ContextChangeIndex independently marks relevant authorized fixed binding dirty, no model wake, natural pre-step/explicit tool pull only, scope+destination/history policy recheck and actual delivery gate.

**三处共享契约的细化**（不是另建模块）：

1. Basis compatibility is a proof, not a common revision integer. Internal owner-owned opaque immutable basis has identity of scope/query/partition, exact semantic/policy/profile/observation version and relevant dependency versions incl negative membership/predicate/coverage, fence and time eligibility. DD01 CommitBasis, DD03 EvaluationBasis, DD04 ContextBasis and PER ViewStamp are distinct contracts; compose within trusted facade using current authorized cut and compare *actual overlapping relevant dependencies* and validity; any unknown relevant version, selector or coverage compatibility => no joint current derived view. Different sources not simultaneous in business time. Unrelated committed journal entries can advance internal head without forcing relevant calculation retry if independence can be proved; do not expose this internal head to UI/Agent. Candidate narrow internal operation (logical, owner private; no schema change):
```ts
type JointViewResult =
  | { kind: 'consistent'; view: AuthorizedJointView }
  | { kind: 'pending'; facts: AuthorizedFactView; safeLimitations: readonly SafeLimitation[] }
  | { kind: 'unavailable'; reason: SafeReason };
interface JointViewAssembler {
  read(scope: VerifiedReadScope, query: ApprovedJointQuery):
    Promise<Result<JointViewResult>>;
}
```
Use DD09 existing loading/ready/stale/unavailable mapping and optional quality/limitations, not new public state machine. If current authorized date=20 but derived view based on 18, current fact-only with explicit pending/unknown derived portion may be delivered (if legal DTO can express it; otherwise suppress affected slice). Alternatively an entire prior still-authorized and policy-permitted coherent view labeled stale/as-of; never combine new date and old risk as a coherent current state. Permission/guard denied/unknown removes affected output incl derived counts; not stale. Prior still-authorized coherent independent slices may continue. Fresh delivery requires scope/fence/destination checked at actual irreversible handoff; if underlying transport cannot prove invalidation/secure boundary, restrict or suppress related delivery, not pretend retraction. No global waiting across independent sources, no new central view owner.

2. Occurrence vs state coalescing vs progress. R-101 18→20→22 while calculation of 20 is running: C81/E1/J81 and C82/E2/J82 distinct, dirty D9→D10; old result B1 cannot commit/clear D10. Current evaluation uses 22 and covers distinct E1/E2 processing eligibility/receipt under PER. No requirement to flash outdated plan 20 once before 22; keep both legitimate authorized history, event notification eligibility independently checked. If 18→20→18 before evaluation, current plan returns 18 but two occurrences remain. If no proven event continuity, current snapshot still usable with history incomplete/uncertain; not fabricate intermediate events, not reissue history. Source checkpoint committed at C81 independent of slow perception; consumer progress only through contiguous durably handled or explicitly persisted obligations, canceled worker never counts as handled. If coalesced state computation skips old result, process event eligibility or record recoverable obligation independently before prefix advance. Unrelated entries may be verified as irrelevant or left beyond current cursor; cannot advance arbitrary unprocessed entries. Slow/out-of-sync view subscriber must refresh authorized Snapshot if no legal continuous Delta; exact base mismatch or guard change invalidates prior stream. UI atomic apply/ack (if supported) is technical receipt, not seen. Explicit markSeen verifies actual shown observation/event IDs/evidence version and current permission, no bulk consume of unseen later change.

3. Command and delivery ownership. External UI/DSH DTO cannot set trusted epoch/guard/revision or owner approval; server rebuilds VerifiedReadScope and exact purpose. Commands use owner-specific idempotency key+canonical digest and typed Result/Failure per C08. Same ID+digest returns already committed receipt only under current authorization; same ID different content conflict, unknown commit first lookup authoritative receipt (no blind retry), stale basis reacquire/recompute. Authorization unknown/denied cannot masquerade as empty results; limited coverage/freshness/derivation pending is legitimate quality only when actual facts authorized. Agent prepared context with dirty D9 and accepted receipt arrives after D10: receipt may prove the old handoff if authorized/actually occurred, but cannot clear new dirty; stale not-yet-sent content must be re-prepared or suppressed. Host acceptance ≠ model receipt; delivered historical content cannot be guaranteed recall. Notification delivery unknown stays unknown or uses proven idempotent destination, no universal exactly-once. Model archive is optional passive consumer only; not the commit log, invalidation, admission or success authority.

**独立验收设计 / 手写预期**：同一合成数据、固定时钟、授权/profile 与关系，expected 从业务输入而非被测实现推导。沿 C08/PER-003/005/006、CTX-04/05、原 FR/P2/EP，不新增 release gate。
| ID | 输入/竞态 | 期望/失败判据 |
| --- | --- | --- |
| XCON-01 | 连续 18→20，原基线 V12 | 单合法 event、原子事实/receipt/cp41；获准当前 20；风险仅证据支持；无模型调用 |
| XCON-02 | C81 同 ID/digest 重试；再异 digest | 旧 receipt/无新 event、冲突拒绝；不推进额外水位 |
| XCON-03 | 18→20→22，旧 B1 求值迟到 | 当前 22、两 occurrence、旧结果/clear dirty 拒绝，processed prefix 不越未处理义务 |
| XCON-04 | 18→20→18，或原空依赖新增测试任务/关系 | 两 occurrence/current 18；membership/absence invalidates old basis，增量与全量独立 oracle 等价 |
| XCON-05 | 无关 R-102 更新 / 隐藏范围提交 | 证明独立时保留 R-101 合法计算；隐藏变化不推进对外授权 revision 或泄漏数量 |
| XCON-06 | 已知撤权在 capture 与 commit/handoff 之间 | 立即 gate，旧计算/未发内容/计数阻断，旧 view 清除；合法已交付历史不承诺撤回 |
| XCON-07 | 事务后 wake 丢失、重启、慢订阅/缺 Delta | 从 durable receipt/journal 恢复或合法 Snapshot；无静默丢可靠事件/伪造 live，cp 不因 consumer 失败退回 |
| XCON-08 | date=20 但 derived=18；旧 Agent receipt 到达新 dirty 后 | 当前事实+pending 或整份合法 stale；不拼接旧风险，不清新 dirty，不自动唤醒模型 |
| XCON-09 | 独立来源断开、合法 partial、未授权结果 | 各自质量/覆盖独立；unknown 非 false/complete；授权不可见不泄露存在性 |
| XCON-10 | UI 见 E1 后 E2 进入，迟到 seen E1 | 仅 E1 精确见过版本可确认；E2 未被吞；seen 不改变业务事实/持续风险 |

本轮在 JS 中运行 8 个手写抽象状态用例（normal、duplicate、same ID conflict、new change、membership change、revoke、unrelated commit、return-to-previous-value），实际输出与独立预设一致。它只检验候选逻辑规则，不是仓库源码、数据库/真实授权并发/性能或完整 XCON 验收；没有新增代码测试文件、未修改 oracle。真实交易线性化、授权 delivery transport、持久 journal/recovery、跨源依赖索引仍需工程验证；无数据迁移、无任务授权。此轮收敛建议待用户审阅，下一轮继续 §6.5 的纠偏/撤权/升级并发和 owner command/subscription 边界，完成后才进入工程迁移路径。

##### 6.5.2 第二轮：纠偏、制品切换、撤权的联合契约（Proposed，2026-12-09）

基准 [abe729e](https://github.com/LordVenatagon/dsh-worknerve/commit/abe729ef243e6146a19e091fad5051ece9fc3174)。用户要求继续，非正式批准 §6.5.1。复读 GOV-002/003/§8.7 blob 84936e2、T02/C08 27519f0 §5、ED06 169d1a4 §5–6、ED07 1a6aa6f §4–7、T05 839b4be §A08/09/05、DD02 §4、DD08 §4–7 及 §6.2.1 A/C、§6.5.1。仅统一已有 owner 的交互，不重开 T02、复制其状态机、修改 rc.2/FR/P2/EP、增加中心服务或工程授权。T05/T06 保持现有状态。承接已审 ED06/07 独立 oracle、实际产品/API 及 §6.2.1 成熟组件对照，不将本轮合成结果当新工程实证。

**三种切换而非一种 global reset。** 普通发布可发现 D2 不使 D1 失效；常规升级先离线验证精确候选与计划，正式切换才 quiesce 受影响实例。知识错误经可信核实立即 quarantine，即使 D2 尚不存在；普通反馈仅候选。已知权限撤销/信任失效优先关闭相关 admission/commit/delivery，不等待构建、升级、重算或普通队列；远端未知撤权仍沿 DD02 proof/expiry，不许诺实时。真实业务变化沿正常 ED05/C08 读单元，不视为升级或纠偏。四者在同一可信控制/事务线性化边界协调，各自 authority 保持独立。

| 控制 / 业务资产 | 权威与窄 owner 操作（逻辑名） | 确切结果凭据 |
| --- | --- | --- |
| FeedbackCase / ImpactPlan | Evolution 核实分类、影响、协调；不写 guard/active pointer/事实 | case/impact ref，核实证据，不是批准或修复 |
| approved artifact | ED04 independent validation + trusted approval；ED06 trust Registry | exact report/approval/release digest + 获准能力依赖闭合 |
| KnowledgeGuard | C08 trusted control；根据 verified impact invalidate / verify / release | partition/instance/group、guardVersion、适用 lineage / evidence、当前 generation |
| active installation | Integration / ED06 Manager prepare/activate/restore | UpgradePlan 与 durable active pointer/config/generation/lifecycle receipt |
| read/correction | Adapter Runtime 合法只读、回放/重读；Data owner + shared transaction commit | authorized exact input basis、修正 lineage、commit receipt；ordinary checkpoint 独立 |
| access authority | Authorization DD02 revoke/authorize/fence | current principal/account/partition proof/epoch；不由 release/rollback 改写 |
| projection/derived | Context + Reactive + Perception + capability read assembly | 依据 §6.5.1 的 current authorized view、derived basis、各自 receipt |
| local case close | Evolution 依据 actual owner receipts / runtime verification | exact repaired member/instance/group；不能按企业版本号推断全部修复 |

**贯穿合成实例**：复用 DD08 §6/T06 E04 四流程 L/X/Y/Z，D1 将 status=30 解释为开发完成；L 确认正确、X 确认等待代码审核、Y 经独立核实等待测试环境验证、Z 不足以确定。先 X 用户反馈（候选）、证据核实其适用流程/时间/语义、再由 C08 guard 协调器隔离已证影响组；Y 错误需独立证据，不因值相同自动扩张确定性结论；若 rule metadata/lineage 不足以证明边界，隔离扩至必要受影响的已批准能力和依赖者（不扩大读取权限）。无已证可靠解释的 Z 输出合法 unknown 或抑制；L、独立排期/部署等只有依赖闭合、当前授权、知识信任和 exact lineage 通过才继续。被隔离的状态影响“进行中”范围、统计、关联、风险、注意力、Agent 约束时这些派生也阻断；不能用旧状态继续筛选、隐藏行或当完成；必要时以合法 unknown/partial 表示，不破坏引用闭合。不把已知错误标 stale 继续使用。实例级 generation bump 可使独立在途结果取消后重调度，不意味着全量数据清空；安全旧事实通过当前 fence/lineage 重新授权投影，旧句柄不复活。

```mermaid
sequenceDiagram
 participant E as Evolution / feedback
 participant A as Auth / C08 trusted control
 participant I as Integration / ED06
 participant T as Shared transaction and Data owner
 participant R as Adapter Runtime
 participant P as Context / Reactive / Perception
 E->>A: verified wrong group / impact evidence
 A->>A: close affected admission and delivery now
 A->>T: serialize durable guard and generation
 A-->>P: invalidate affected views and derived output
 E->>I: D2 exact independent report and approval
 I->>I: stage immutable bytes and verified migration plan
 I->>T: CAS active pointer / config / fresh generation / receipt
 T-->>I: activation receipt (guard retained)
 I->>R: admit only currently permitted correction
 R->>T: replay or reread, correction basis / authorized evidence
 T-->>R: durable correction receipt, group remains quarantined
 R->>A: current runtime verification and dependency closure
 alt exact current basis, trust and authorization still valid
 A->>T: verify + clear guard by CAS / invalidate old view
 A-->>P: rebuild authorized facts / derived basis
 P-->>E: actual owner verification evidence
 else new source, revoke, trust failure or missing evidence
 A-->>P: retain quarantine or authorized safe subset
 end
```

**切换边界具体约束**：
1. UpgradePlan 复用 ED06：绑定 instance/config generation、base/target artifact digest、report/approval/release、permission diff、cursor/semantic/private state compatibility、migration strategy、affected capabilities、recovery plan/confirmation。准备字节与 copy-on-write staging 在短事务外、校验 exact digest/安全持久可读；不能假称 filesystem+SQLite 原子。切换前 durable intent/闭门、旧 generation 失效，排空或取消旧运行；短事务重验当前信任/批准/epoch/generation/config/plan，CAS 写唯一 active pointer、获准配置/私有状态、fresh generation、journal/receipt，旧结果不再可提交。预检不得向消费者发布、不推进正式 cursor。若 cursor contract 无法证等价，清除受影响基线、ED05 重新合法读取（不是恢复历史 cursor 或假造业务删除）；无权限扩张自动通过。激活只证明制品切换，不等运行健康、纠偏完成或 guard 解禁。
2. CorrectionPlan 复用 ED07：exact target bundle、ImpactPlan、current partition/epoch/generation/guardVersion、affectedGroups、effectiveRange、authorized sourceEvidenceRefs、base revision/input dependencies、strategy/replay-or-reread、expected contract、idempotency key。修正只通过原 owner 可信窄端口（§6.2.1 A），允许获准隔离内提交，不允许普通 sync 绕过 guard。不因重读而推进受隔离父 read unit 的 checkpoint；若独立的合法 ED05 完整单元可提交真实变化则按其契约单独推进。无法取得原始授权证据则获准重新读取；无可证输入保持 unknown/quarantine。纠偏修正旧解释，不逆转较新真实事实，不伪造业务时间或 Event；源更新与知识重释若能用同一可信语义下前后证据分离，则分别以 knowledge/business 提交；若不能证明连续或顺序，安全当前基线+history incomplete，不制造中间事件、不补造通知。新数据可以在隔离范围中通过合法纠偏读取/写入流程获得，不能为了更新水位开放普通读写。
3. 解禁 proof 必须绑定具体 member/instance/group、当前 exact active artifact/rule/semantic、当前 epoch/generation/guard version、修正 receipt+事实及依赖 basis（含 coverage/membership）、独立运行验证 report；作为现有 guard owner 的可信内部引用，不新造公共 approval/ABI。候选窄交互 `verifyAndRelease(verifiedGuardReleaseRequest): Result<GuardReleaseReceipt>` 只是描述原 C08 owner 操作。若修正与验证解禁分两阶段，修正事务后仍隔离；验证结果在同一可信事务协调边界复核所有相关依赖、当前 gate 与 proof，CAS guard verified/clear（沿 C08 状态含义），提交必要失效并使旧 view handle 失效。任何较新源证据、scope/guard/版本或相关依赖改变，旧 proof 不得开门；重新取当前证据并有界重验。只有能证明不相关才可不因全局 revision 变动而重算。不得出现 guard clear 但仍可读取旧错误投影的窗口；优先从已提交且匹配的新事实重新构造合法 Snapshot；无法证明安全连续则 reset 授权订阅，不补发隔离期间内部 Delta。Perception 依据新事实重新计算，knowledge 不是业务发生，不重播已失效/错误通知；Context/Agent 未发送旧 payload 作废，不主动唤醒模型，既有不可逆交付无法保证召回。涉及权限未知时 deny，不是 stale；未影响范围仍可授权消费。
4. 已知 revoke 优先关闭当前 admission/delivery，按 DD02 与同一事务 owner 序列化。若写先线性化，可合法私下完成但撤权后不允许新交付；若 revoke 先线性化，旧写/旧 correction/旧 activation/release 拒绝，不推进 checkpoint。revoke ACK 只在 durable fence 确认，错误/崩溃维持 fail closed，重启重新核验真实来源权限、信任及控制恢复，不能用历史 DB 备份恢复许可。隔离或授权变更不因失败恢复自动撤销；新授权/恢复新 token 不复用旧句柄。无真实原子 handoff/取消证据的敏感宿主路径 blocked，已合法本地独立范围继续。用户 V 的实例未安装或未验证 D2 时，U 的修复不改变 V；离线成员只能依据实际获准信任期限/已收到控制证据运行，不能承诺远端立即知晓。

**具体竞态样例（公开合成）**：D1 旧解释 X=完成，源计划 18 日、source rev40、checkpoint cp40。经核实隔离 K5→K6，实例 generation G3→G4；D2 激活 G5，仍隔离。纠偏 capture rev40；合法独立排期流实际提交 18→20 或修正重读获得更近期证据。若该变化属于修正/派生依赖，旧 rev40 计划不能覆盖新日期或持旧 proof 解禁；若严格独立则可保留不受影响的修正。合法独立业务流独立 checkpoint 按 ED05，纠偏不得推进其水位。源事件有连续可证时保持唯一真实改期；status=等待代码审核是知识修正，不生成虚假“重新进入开发”事件。若 rev40 纠偏已写入而 rev41 相关变化在独立验证后、解禁前到达，release CAS 必须失败，仍隔离；重新读取当前 basis 和验证才可放行。若其间 E7→E8 已知撤权，先关 gate，即使 D2 验证成功也不得送达、重放或回滚获得权限。

**失败恢复表**（复用 ED06 journal/receipt、DD01 unknown outcome、C08 guard；无通用 workflow engine）：

| 故障点 | 恢复依据和合法出口 |
| --- | --- |
| 下载/验证/迁移 staging 未完成 | active pointer 未切换；只清理候选临时资产，常规升级旧版若仍合法继续；已知错误 guard 不变 |
| quiesce 后切换前崩溃 | 查询 durable intent、pointer、receipt、当前信任/权限；可安全恢复仍正确旧版/独立组须 fresh generation；否则停止相关能力 |
| active pointer 已切换但响应丢失 | lookup exact lifecycle receipt；核实目标字节、配置、新 generation；不得盲重放切换或同时启动两版 |
| correction 事务失败或结果未知 | 先查 correction receipt/合法 basis，证实未提交才有界重试；guard 保留，源 checkpoint 不随纠偏失败回退 |
| correction 已提交，解禁前崩溃 | 恢复当前 guard 和 actual corrected basis，重新运行必要验证；不能仅看 artifact 已安装或旧 report 解禁 |
| 解禁事务成功、通知丢失 | 当前授权重验，从 durable control/journal 重取新投影，旧派生/缓存失效，不伪造 live 事件 |
| D2 健康失败且需要回滚 | 另行明确操作，重验 D1 信任/兼容/当前授权及正确影响组；fresh generation；不得恢复已知错误组、旧权限、覆盖已提交的新业务事实或重放旧 checkpoint |
| 权限/信任证明不可核实、DB 状态不明 | 相关范围 fail closed，recovery-required；不保证旧备份恢复、无授权重试、或全系统停用 |

明确恢复义务：Integration 恢复 lifecycle/active pointer；Authorization/C08 恢复 gate；Data/Adapter 核实 read/correction receipt 及水位；Reactive/Context/PER 恢复合法派生/订阅；Evolution 只通过实际 owner receipts 记录 case/attempt closure。任何 owner failure 不能靠另一个模块把状态强制改为 success。未来 V1 模型观察只记经许可结果，不参与处置。

**联合独立验收扩展（XCON-11–20，沿现有 PKG-08–12/14、EVO-05–13、C08/PER/CTX，不增加发布门槛）**：
| ID | 输入/故障 | 手写预期和失败判据 |
| --- | --- | --- |
| XCON-11 | 反馈未核实，正常新版本可发现 | 不改变 guard/active pointer/事实；分别走核实与正常升级 |
| XCON-12 | 已证 X/Y 错误、L 独立正确、Z 未知；隐藏依赖 | 仅授权且已证独立继续，影响闭合；未知无伪完成/计数泄漏 |
| XCON-13 | D2 已独立批准并激活，未完成 correction | 新 generation；guard 保留；旧结果拒绝；不关闭 case |
| XCON-14 | 同源输入重释，真实改期并发 | knowledge 与已证 business 分开，source checkpoint 仅合法读单元推进；不覆盖新日期 |
| XCON-15 | 相关源变化/新 guard 在 capture→commit 或 verification→release 之间 | stale basis/旧 proof 拒绝；仍隔离；重验当前证据 |
| XCON-16 | revoke 发生在 activation/correction/release/handoff 两侧 | 先线性化提交可私下完成，先 revoke 则拒绝旧写；已知撤权后无新交付或恢复旧权限 |
| XCON-17 | 切换前后、修正后解禁前、解禁后通知前 crash / lost receipt | 恢复唯一 active generation、真实 receipt 与当前 gate，不盲重放或读旧投影 |
| XCON-18 | D2 已提交日期 20 后故障；回滚 D1 已知错误或正确独立组 | 仅合法独立范围安全恢复 fresh gen，保留新事实/合法事件；已知错误仍阻断 |
| XCON-19 | U 修复、V 未升级或离线、不同授权账号 | closure 仅 U 已验证 group，V 状态独立，不复制事实/权限 |
| XCON-20 | 隔离时旧 UI/Agent payload、解禁时不连续订阅 | 未交付旧内容拒绝、授权 Snapshot/合法 Delta、重新感知；无伪 live 或历史召回承诺 |

实际执行 10 个 JS 抽象转移用例，手写预期全部吻合：未核实反馈、激活未修复、修正后解禁、修正前源变化、修正后解禁前源变化、撤权、已知错误回滚、合法回滚保留事实、另一成员独立、新 guard 拒绝旧验证。该模型只验证逻辑示例，不是仓库工程、实际 SQLite/文件系统崩溃、真正并发、ACL/IPC/DSH、安全性、独立 oracle 或正式 XCON 通过。未执行 repo tests、未改代码/任务，未渲染图。真实依赖索引精度、文件 staging 持久性、事务线性化、host gate、离线信任策略待原 #11/#12/#13/#14 等获准实证。该轮 Proposed；下一轮集中 owner command/preview/confirmation、订阅/分页/receipt 的边界收敛，按共同契约审查结果决定是否可进入工程迁移顺序，而非提前宣称联合审查或 T-DoD 结束。

##### 6.5.3 第三轮：可信应用入口、命令、查询、分页、订阅及凭据收敛（Proposed，2026-12-09）

基准 [b9a46cf](https://github.com/LordVenatagon/dsh-worknerve/commit/b9a46cf8f0c70d21c82aeea63b598ec3271d33ee)。复读 GOV-002/003/§8.7 84936e2、C08 27519f0 §2–5、CTX 432123b、PER 2b9649b、DD01/02/04、DD08 §4/7、DD09.4/5、§6.5.1–2。用户继续推进，不等于正式确认候选。结构零基复审：UI/Agent 各自直接调用 owner/DB（易形成不同语义和授权旁路）、万能 command bus/CQRS/event sourcing（复杂度和通用动态入口超出需要）、可信应用 facade + 固定类型化 owner ports（首选，复用现有 schema/Result、统一 admission/错误/恢复但保留所有权）。不是新的域、公开协议、网关进程、全局工作流或全局事务；不修改 rc.2/FR/P2/EP，未授权实现或创建任务。

成熟机制对照（2026-12-09 官方文档复核）：[Kubernetes API Concepts](https://kubernetes.io/docs/reference/using-api/api-concepts/) 的一致 list/continue、watch resourceVersion 及历史不可用 410 后重新 list/watch；只借鉴固定基准和显式失效，不照搬 etcd、全局 resourceVersion、HTTP 410 或其默认 TTL。其一致快照不是 WorkNerve 的授权证明或正式业务 occurrence。[Stripe idempotent requests](https://docs.stripe.com/api/idempotent_requests) 区分相同 idempotency key 重试与参数冲突，说明 key 淘汰后可能重新执行且 v1/v2 行为不同；只借鉴 key+digest/receipt，禁止在当前撤权后重放旧敏感结果或默认依靠超时后同 key 安全，不采用其支付流程/固定 TTL。[SQLite WAL](https://www.sqlite.org/wal.html#concurrency) 的读事务固定 snapshot，长读事务可阻塞 checkpoint；首版优先短读事务+有界基准重验/失效，不为翻页一直占用 SQLite read txn 或无依据承诺可读任意历史 snapshot。实际 sqlite runtime/version/WAL（包括官方 WAL-reset bug 修复适用性）纳入迁移实证，不能从 Node 版本猜 bundled SQLite。

**共同入口与 owner**：
```mermaid
flowchart TD
 U[Atlas / local management] --> F[Trusted typed facade]
 H[DSH approved scoped tools] --> F
 X[Professional surface when authorized] --> F
 F --> A[Trusted caller / schema / authorization / purpose]
 A --> Q[Query and resolve]
 A --> C[Typed owner command]
 A --> S[Authorized subscription]
 Q --> CT[Context and Perception reads]
 C --> B[Binding / Integration / Evolution / Perception owner]
 S --> V[Authorized view projection / current fence]
 CT --> V
 B --> T[Shared trusted transaction / receipt or owner operationRef]
 T -. relevant invalidation .-> V
 V --> D[Verified destination delivery]
```
Query/subscribe 不修改正式业务事实（内部合法缓存、依赖登记/诊断、订阅资源等不属于业务命令）；Command 只表达已获准具体意图，实际状态由 owner；Receipt 证明特定已发生阶段，非另一种业务权威。客户端/Agent/专业 UI 都不能持私有 scope、SQL、动态 handler、任意工具执行、审批凭证、owner mutation；入口仅注册固定 operation schemas、明确 consumer role/operation/purpose/required checks/owner/result projection。工具入口与 UI 入口可调用同一 owner，但允许能力集与目的地不同，不能自动互相开放；后台 Adapter/Reactive 不通过伪造用户 command 获权。没有公共 enterprise write/action 的当前授权；仅现有 local observation/association/confirmation/lifecycle 允许项。原 CTX native 逻辑工具与 rc.2 AgentContextRequest 维持不变，内部 DTO 单独 formatVersion，closed schema/unknown version 安全拒绝，禁止将裁剪的 entity/partial page 冒充合法完整 rc.2 Snapshot。新增具体业务操作需经现有授权和 GOV-003 结构复审，不预注册未来系统资源/任务执行空接口。

**A. 命令及可信确认（沿 DD09.4/ED02/04/06/07/PER/CTX）**：
客户端提交具体 typed DTO：例如 bindSession(targetRef, sessionRef, expectedBindingVersion, requestId)、markSeen(observationRef, shownEvidenceVersion, requestId)、confirmProfilePreview(previewRef, expectedVersion, requestId)、applyUpgrade(planRef, expectedVersion, requestId)。命名仅示意，原领域字段及权限适用；普通关注/排除与合法绑定操作不强制通用 preview，涉及精确批准/长期规则/外发/升级等依各 owner 确认边界。不能信任 body.actor/confirmed/approval/epoch/guard，可信 host gateway 解析真实 caller、实际显示及明确动作，确认绑定精确 candidate/bytes/report/plan digest、subject/partition/operation/purpose/destination、expected version、当前适用 policy/fence/expiry；内容变化或过期返回 safe refresh-required（映射 C08 conflict/approval/stale-fence），不得悄悄刷新后执行旧点击。问答/聊天自然语言/DSH approval intent 非通用审批；复用 §22.6.2 已审原生 user-questions 实际源码限制，不能通过 timed/late answer 自动恢复 Agent 或副作用。无法证明宿主确认边界的写路径 blocked，允许可信本地面板替代，不要求重复人工确认。

共同私有命令处理约定（不是一个允许任意 command 的 public invoke）：
```ts
// Schema and handler are static per operation; input/receipt types owned by domain.
type CommandOutcome<R, O> =
  | { kind: 'committed'; receipt: R }
  | { kind: 'accepted'; operation: O };
interface ConfirmProfilePreviewInput {
  previewRef: string;
  expectedVersion: string;
  requestId: string;
}
// Dedicated trusted handler; caller created from verified transport, not request JSON.
interface ProfileConfirmationHandler {
  confirm(caller: VerifiedCaller, input: ConfirmProfilePreviewInput):
    Promise<Result<CommandOutcome<ProfileReceipt, ProfileOperationRef>>>;
}
```
同步短事务 commit receipt 与长操作 accepted operationRef 严格分开（后者也须已证 durable admission/owner checkpoint，非完成）；长操作通过现有 owner status/cancel/resume、独立尝试/receipt，不能把 facade 的 accepted 当成功或自动重放。idempotency identity=(verified command authorization namespace/actor binding, owner, operationKind, requestId)，请求摘要由固定 canonical DTO（精确 target/expected version/confirmed intent/candidate digest 等语义字段）生成；不含 transport nonce 或重试时间；客户端请求 ID 不作为权限或业务 identity。稳定原请求重试时，①重新验证 caller 及当前读取/操作许可（receipt 访问的当前权限），② owner 查同 key+digest 的持久 outcome，已完成则返回当前安全投影，进行中则返回同一 operationRef/busy；不同 digest=conflict；③仅新命令再校验当下 preview/expected basis、确认尚合法未用，atomic commit state/receipt/consumption/invalidation 或 durable admission。精确预览已消费/旧 expectedVersion 不应阻止合法的已提交同 digest 查 receipt（不重新执行）；首次提交须新鲜确认。并发不同 requestId 使用同一次单用 approval/confirmation 必须由 owner 同事务 CAS 防重复，允许多用的持续授权不是一次性确认，按原政策。真正不同的新意图使用新 requestId 和当前确认；不以客户端取消推断事务回滚，不允许超时自动换 ID 重试。取消只作用于 owner 可取消阶段，已提交事实不撤销；外部副作用未知仅凭真实 downstream receipt/idempotency proof 安全恢复，otherwise recovery/unknown，不宣称 exactly-once。receipt retention 对应恢复义务、有效请求期和批准策略，不能因清理旧 receipt 把旧请求当新命令：超出可验证重试窗口必须重新获取状态/意图确认（可信 admission token/window 或等价 owner 版本条件）；长期未决义务在终态/有界处理前不淘汰，不声称无限期幂等。已知撤权后即使 receipt 存在也不返回敏感旧结果。

```mermaid
sequenceDiagram
 participant U as UI or permitted caller
 participant F as Trusted handler
 participant O as Domain owner
 participant T as Shared transaction
 U->>F: typed intent / requestId / exact expected ref
 F->>F: verify caller and current permission
 F->>O: approved typed command
 O->>T: lookup idempotency identity and digest
 alt already committed and currently authorized
 T-->>U: current safe receipt projection
 else new request
 O->>O: verify exact confirmation and current basis
 O->>T: CAS / commit or durable operation admission
 T-->>U: committed receipt or operationRef
 else mismatched / stale / denied
 O-->>U: safe conflict / refresh / unavailable
 end
 Note over U,T: lost response -> lookup same identity, never blind repeat
```

**B. 查询与分页**：复用 §17 ContextReadPort query/resolve/traverse/evidence/capabilities 和 §6.5.1 joint assembly；允许白名单 selector/field/filter/order/relation/depth、预算，固定 tie-breaker=canonical stable key。先在授权子图内筛选/排序/计数、遍历及引用闭合，后返回获准最小字段及 quality/asOf/coverage/limitations；隐藏属性、路径、存在性、统计不得成为 oracle。unknown/partial/unsupported 与 empty-complete 区分，不能用没有权限的数据判定业务完成。首版具体方案优先 bounded keyset + 依赖/授权基准重验：初页短一致读 txn 获取固定获准 query basis，输出 opaque continuation。可信服务保存或鉴别 cursor state（scope/actor/partition、query fingerprint/selector/sort/field、purpose/destination、semantic/policy/fence、basis、lastSortKey、remaining budget、expiry/incarnation），每页当前 authorize/verify 并与实际相关 membership、order/field dependencies 检查，仍可证明相容才在短事务读后页；若无法证明相容/保留安全固定基线则 cursor-invalid 并重新开始；不能依赖 keyset 本身证明一致 snapshot。允许预算内已获准不可变小投影快照，但须当前授权重验，寿命有界，过期释放、撤权清除；默认不维护无限历史。cursor 是不透明导航引用、非 bearer access token；不接受客户端自报剩余预算或位置，预算绑定整个 query session/可信 owner，重放 cursor 不得重复取得额外预算（同页幂等返回当前获准最小结果或按可信重放额度；原查询链不可扩容）；并发同 cursor 串行/CAS，不允许分叉超预算。新 query 仍受全局每主体/来源资源配额，不让重新开始绕过资源限制。查询 AbortSignal/组件卸载取消不必要的工作/旧回调；若服务端不支持，丢结果且不承诺中止，仍有界；所有最终交付重验。分页可跨无关 commit，不能跨相关变化静默拼接。首版不强求复杂 MVCC history。

合成示例：获准进行中需求按提测日期、EntityRef 排序，固定基准 Q12，第一页 R101/R102，后页待 R103。R103 改期进入第一页位置，若直接 OFFSET 或从旧 lastSortKey 继续会遗漏；重验 membership/order basis 失败，重新获取当前基线，不悄悄拼接 Q13。另一无关来源变化且可证不影响筛选/排序/依赖可继续；R103 被撤权则旧 cursor 不可复用，即使排序未变。预算/时效不足返回明确限制，绝不能称已完整读取。

**C. 授权订阅与重连**：采用 DD04/09 已有 snapshot+subscribe barrier，逐实际 transport capability 分级（不是三套领域 API）：首版能证明安全、有界通知时优先 invalidation + fresh authorized snapshot；已证完整合法 Delta 连续性、atomic apply、receipt/恢复时可用 Delta 优化；无可用 push 时合法有界 polling 并明确 freshness/coverage，不虚称实时。数据订阅不等业务事件可靠通知；PER event eligibility/obligation 仍由后台持久 owner 独立处理，重取基线不制造实时事件。建立：trusted scope+query → register wake/dependency → consistent baseline and durable head → recheck head/fence（捕获注册窗口提交）→ deliver baseline → drain compatible change or reset；先 baseline 后裸 subscribe 不允许。每帧携带当前 authorized stream/view basis 与本地 subscription incarnation（私有 transport envelope，不加 rc.2 字段）；只在同 stream namespace/workspace/epoch、匹配 baseRevision、revision 单调递增而非必须+1、schema/keys/reference closure/commitId digest 合法时原子 apply；重复已证 frame 不重应用，不同 digest/旧 stream/gap/overflow/reset 重新获准 snapshot。不要把 filtered raw journal seq 的跳号当作缺口或将内部序号暴露。进程/订阅重建使用新 generation；旧请求回调、晚到 frame/ack 不覆盖新视图。慢消费者队列有界，失效合并并显式重取，后台正式 occurrence 及可靠义务不能因 UI 溢出被吞。transport 断开/lease/权限未知时清除相应受管视图；仍可证且允许保留整份 prior coherent view 才显示 stale/asOf，已知 revoke/guard 不允许 stale；客户端不可保证删除已复制的内容。无证明可靠跨进程 gate 时不提供相应敏感 push。关闭 surface 释放自身订阅，独立后台消费与持久进度仍运行（宿主允许）；Agent 不复用 UI 全量 stream，CTX Change Index 只在实际合法步骤/显式 query 交付，no automatic wake。

```mermaid
sequenceDiagram
 participant V as Authorized view client
 participant C as Context facade
 participant J as Trusted committed journal
 V->>C: open scoped query
 C->>J: register wake then read consistent cut
 J-->>C: baseline V12 and internal head
 C->>J: recheck dependencies / head and fence
 C-->>V: authorized baseline V12 / stream generation
 J-->>C: relevant committed change
 alt verified continuous delta
 C-->>V: delta base V12 -> V15
 V->>V: atomic apply
 else gap / overflow / unavailable
 C-->>V: safe reset or invalidate
 V->>C: reopen fresh authorized view
 else revoked or permission unknown
 C-->>V: block and clear managed view
 end
 Note over V,C: apply/ack is not user seen
```

**D. Result、receipt、错误与恢复统一**：沿 C08 §3 已有 FailureCode（unauthenticated/forbidden/rate-limited/transient/cursor-invalid/contract-drift/inconsistent-page/invalid-data/cancelled/unsupported/budget-exceeded/conflict/stale-fence/store-error/integrity/untrusted/approval/compatibility/dependency/migration/busy/recovery），不是新的 wire enum。公开/模型返回 safe projection：resource unavailable 不区分隐藏不存在/拒绝，diagnosticRef 也需授权，不能返内部 exception、SQL、秘密/规则细节；quality=unknown/partial/pending 是已授权事实的质量，不是 Failure 被吞；协议失败按 Result 显式处理。transient/rate-limited 仅在操作本身可安全重试且预算许可时按 backoff，conflict/stale-fence/cursor-invalid 重新取当前 basis；approval 需要新的确切许可，unsupported/compatibility 不盲重试；integrity/untrusted/store-error/recovery 按原 owner 安全恢复，未知 commit 查 receipt 而非当 rollback。cancelled 不证明任何已发生副作用被取消。Receipt 分类固定：command committed/durable admission、read-unit commit/checkpoint、correction/activation/guard release、Perception processed/seen/delivery、Agent actual host acceptance、UI transport ack 等由各 owner 定义，不能跨类替代。客户端 render success 非业务成功、tool result 非独立验证、UI ack 非 seen；关闭或已读不清业务风险。所有敏感 handoff 同 §15 gate；已交付宿主历史不承诺召回。模型能力旁路仅被动记录，不参与这些命令/query/预算/decision。

**联合验收扩展 XCON-21–30**（原 FR/P2/EP、CTX/PER/ED/PKG/EVO 的跨边界补充，非新发布门槛或独立任务）：
| ID | 输入/步骤 | 预期及失败判据 |
| --- | --- | --- |
| XCON-21 | UI/Agent 伪造 caller/confirmed/owner/format/任意 handler | 固定 schema、实际 caller、独立允许集；拒绝旁路 |
| XCON-22 | 确认预览后变更 digest/version/route/permission | 未提交新命令拒绝/refresh；不复用旧确认 |
| XCON-23 | commit/accepted 后响应丢失，同 key+digest、异 digest、并发第二 requestId | 当前授权安全原 receipt/同 operation，异 digest conflict，单用确认不重复执行；过期未证重试不盲执行 |
| XCON-24 | 取消/timeout、长操作 accepted 后实际失败、外部交付未知 | 独立状态与 owner receipts；不宣称 completed/rollback，未知恢复有证据 |
| XCON-25 | 查询按隐藏字段排序、hidden bridge、未授权/不存在、partial | 不泄漏实体/数量/存在性，区分获准空集与 unknown |
| XCON-26 | 分页间相关插入/改期、独立来源变化、cursor 篡改/并发/预算增大 | 仅可证相容继续；失效重取；总预算不可复制扩大 |
| XCON-27 | register 与 baseline 中间新提交，wake 丢失 | 重新检查 durable cut/head，无 silent lost wake |
| XCON-28 | 重复/错 base/gap/旧 stream/slow subscriber/无 push | 原子 apply 或安全 reset/poll，旧回调拒绝，不伪实时或吞正式 occurrence |
| XCON-29 | cache/cursor/frame/receipt 及准备结果与撤权并发、重授权 | 每次当前权限、已知撤权后无新交付，旧句柄不复活 |
| XCON-30 | UI ack/seen、Agent acceptance、校验 receipt、正常源更新同时发生 | 不互代、不清除新 dirty/风险、不自动模型唤醒；joint view basis 相容 |

本轮 JS 手写抽象规则 11 个断言（同请求丢响应重试/异内容、旧预览、未验证确认、合法 page、换 query、旧基准、预算放大、delta base/gap、旧订阅、撤权后 receipt/cursor）均吻合手写预期。仅检验逻辑片段，不是实际源码、安全并发、DSH transport、SQLite、性能或独立验收结果；未运行仓库 tests 或 Mermaid 渲染、未创建工程文件/任务/依赖。

**联合审查阶段小结（review candidate，不是 Theory Complete）**：§6.5.1–3 已覆盖主要正向变化链、纠偏/撤权/升级链和通用可信消费边界；统一口径是 owner 窄接口、scope/fence、actual dependency basis、typed receipt、safe quality、三类入口及可降级订阅。既有文档如 DD01 TrustedTransactionPort 行为列表与 §6.2.1 领域窄 port、DD09 的 ViewClient 与此处 subscription envelope 是同一行为的不同层级，不是竞争 API；优先实现满足合同的最小适用切片，不为每个示意 interface 创建类。未发现必须重开冻结 rc.2 或引入新核心域的证据。待用户确认这三轮收敛；允许在设计层继续下一阶段“工程迁移路径与建设顺序”，不等于软件设计最终确认、Task Ready 或扩大工程授权。TD03/04/05/06 有新增逻辑证据，真实 host/gate/DB/compatibility/independent tests、任务依赖与完整交接、最终资产收敛和 TD01–08 审查仍开放。下一阶段按实际 main tree/Issue/PR、已有 SIM03/04 oracle 与授权逐一核对；规划纵向可执行切片、兼容迁移/失败回退、公共平台最小真实接入与原任务复用，避免重做已验收成果或改写盲测，区分当前 Connected Perception 和第一大版本后续能力。


<a name="dd-10"></a>

##### 6.5.4 Phase III J03 统一接口落点与联合审查（2026-12-09；Proposed / Review-ready 候选）

基准 `e28d6be613d26c892eb87b810f86c7fff7e804e4`，复核 GOV-002/003、原 C08 §2–5、DD01–09、PER004/005、CTX04、T05 身份授权和现有 XCON01–30 §6.5.1–3。J02 A–G 尚待明确确认；此处只收敛跨域行为和私有接口，不改变领域已批准语义、rc.2 schema、在途 #10 SDK/独立 oracle、FR/P2/EP 或工程授权。J03 不是第三份公有协议或新任务。TD03/04/05/06/07；以下接口名称为既有接口的工程落点，不要求复制所有示意类型或新建 class。

**1. 固定调用与共享边界。** 外部只用现行 capability DTO / C08 wire；可信入口绑定 actual caller/operation/purpose/destination/schema/expiry，重建 VerifiedReadScope（不接收客户端宣称的可信句柄）。当前合法普通操作自动校验，不重复人工确认；扩大范围、精确审批和特定外发仍按原 owner 确认。私有端口优先复用 DD01 commit/receipt、DD04 ContextReadPort、DD06 PerceptionInputPort/PerceptionPort、DD02 DeliveryGate、DD08 ED06/07 commands。DD01 TrustedTransactionPort 的行为清单拆为原 owner 的窄 commit port（adapter read unit / evolution correction / perception observation），可信 infrastructure 注入一个静态事务协调者，不建通用 command bus、公开 SQL/任意回调或第二事实库。固定类型化 query/command/subscribe；内部 journal/dirty/due 只表达已提交变化与处理义务，不代替审批、调用结果或业务发生。Authorization 逻辑拥有当前 grant/epoch/guard 判定，Integration 拥有 active artifact/generation lifecycle，受信 Control/Transaction 对这些私有栅栏同序写入（只一份 KnowledgeGuard 记录，DD08 负责 impact/verification evidence）；不新增独立 Guard 服务，不因共库将其他 owner 的状态改归 Data。具体文件/表名可逆实现交工程。

**2. 事务、基准、版本与恢复的唯一行为（承接 DD01/02/03、C08）。**

- ReadUnitKey = verified authorizationPartition + instanceId（或已独立验证等价实例）+ streamKey + capabilityKey + scopeKey + cursorContractVersion；编码沿 C08 实际已验证 codec，不另造公有 ID。默认跨 instance 不共享 checkpoint。sourceInstanceId 是来源身份，不是 instanceId；credential 轮换与授权 epoch 更新不能改变稳定业务身份。执行票据绑定 exact package/profile/rule refs、run/attempt、当前 fence 和预算；SDK/Mapper 只提供未受信候选，可信验证后形成 ValidatedReadUnit，不能自签批准/证据/来源权限。
- 私有 VerifiedInputBasis 只由可信读取生成：包含 partition、安全/语义/权威规则版本、所读 material/resolution 版本、实际 predicate/membership/absence 依赖（含影响选择的竞争 assertion、关系新旧成员）、coverage/quality、适用时 profile/observation/due/clock validity。实现可用持久 object/predicate revision 或经独立证明等价的保守 scope 版本；不能只比较 global journal seq、public view revision 或返回行。保守失效仅对合法内部计算，隐藏变更不得产生公开 revision、计数或诊断差异。评估基准另含 dirtyGeneration、固定求值时间及当前 fence；时间敏感输出在相关阈值跨越后需重算或明确未知，不把旧结果声明当前。未能证明不相关则拒绝提交/组合，不能按字段值偶然相同接受 ABA。
- read-unit 提交：当前授权与可用控制状态 → 同 key+digest 持久 receipt 查询（旧 expected checkpoint 不挡合法查询）→ 仅新写复查 exact refs/fence/checkpoint/完整 input basis → 同一短事务原子写事实、证据、引用、真实 occurrence、合法 coverage/checkpoint、receipt、journal/失效义务 → COMMIT → 尽力唤醒。相同 key 不同 digest 拒绝。私有 command idempotency 绑定当前核实 actor/namespace、owner、operation、requestId，digest 由规范语义 DTO 计算；旧预览对合法旧 receipt 查询不造成重复执行。错误/超时/取消不能证明 rollback。receipt 缺失仅在 store 完整且重试窗口/未提交可证时才允许同一意图合法重试；否则 recovery/unknown，不换 ID 盲重放。事务中无外部 IO/模型/长求值，受信静态原子组不允许任意 domain SQL。
- Perception commit 同一短事务复查全部依赖/fence/dirty/profile/observation 并保存自身 observation/episode/intent/receipt/consumer progress/due 或可恢复等价义务；source checkpoint 不动。逻辑处理前缀不得越过尚未处理且未持久化义务的 occurrence。可合并状态重算，不吞真实发生；通知/宿主投递不在 DB 原子事务，另由 owner 记录 actual outcome。
- Context 基础查询不调用 Perception evaluator；capabilities 在一致获准切点或可证明相容的 basis 组合当前事实与已提交派生。每次对外送达再重验当前权限、目标、相关 basis/时效；不相容时 current facts + pending/unknown derived 或整份仍获准且策略允许的 prior coherent stale view。已知撤权/guard 或必要许可未知时不使用 stale。公开 revision 仅同授权 view stream 有意义。现有 Snapshot/Delta 格式保持不变，私有 envelope 含 stream incarnation、basis、必要 transport version；缺连续证据用 invalidation + fresh snapshot，实际无 push 用有界轮询，不伪造 delta 或 live。分页短读事务+opaque continuation 绑定 query/basis/fence/budget/expiry，相关谓词变化重取，重放与并发不可扩大预算。

**3. 必须实证的跨进程撤权与交付接缝（XCON06/16/20/24/29/30）。** 现有 C08/T05 要求已知失效优先关 admission/delivery，持久 fence 与写入共同线性化。独立可信进程若选用（J02-G 候选），写入的最终 admission/fence 和持久事务仍在单 owner；宿主侧必须在真正不可逆交付边界验证实际 caller、route/retention 和当前准入，并与该边界的失效顺序协调。仅 core 生成 token/检查 epoch 后跨 IPC 排队，再由 host 异步注入历史/模型，存在 TOCTOU，不能宣称满足即时撤权；已获准准备 payload 不是已交付。候选安全路径：让实际 sink admission 由能证明与相关失效共同排序的可信边界承接（优先复用真实 DSH 原生能力）；所有相关失效必须进入该边界，不能仅依双进程缓存或无证异步通知。必须分别记录 known-at、gate-close、durable revoke ACK、actual irreversible acceptance；不能把远端尚未知的源 ACL 变化、传播延迟或外部已交付历史冒称已撤回。跨进程/宿主交付无法证明该行为时，对应敏感交付 blocked，不能用短 TTL、重试、用户确认或事后删除替代；仅保留合法本地替代视图。已连接受管 UI 收到失效/断开/证明到期立即清除或按明确允许的合法缓存政策处理；不得承诺已复制数据可召回。H1/H2/H3 必须使用实际 DSH/Windows 交付/重载/断链/延迟和事务竞态实证，失败复审拓扑或阻断该交付路径。不同 owner incarnation / lease / stale frame 拒绝，不以重新授权复活旧句柄。此处是实证阻塞路径，不假定已有可用宿主 API。

```mermaid
sequenceDiagram
 participant A as Adapter / evaluator
 participant T as Trusted transaction owner
 participant G as Current authorization and guard
 participant H as Actual host delivery boundary
 A->>T: verified update / expected basis
 G->>T: invalidate or ordered commit admission
 alt revoke precedes commit
 T-->>A: stale-fence / forbidden
 else commit precedes revoke
 T-->>A: durable private receipt
 end
 A->>H: prepared payload, not receipt
 G->>H: relevant invalidation (ordering must be proven)
 H->>H: actual sink admission ordered with applicable invalidation
 alt current legal handoff proven
 H-->>A: actual acceptance evidence
 else stale / uncertain / no proven boundary
 H-->>A: block or unknown outcome
 end
 Note over A,H: asynchronous check then enqueue is not a proof
```

**4. DD08→DD04→DD06 企业必要门槛的最小私有契约（补齐 §19.0、§6.7.5.1 Design Gap）。** 产品语义沿 PER004 和 SEM，批准的业务知识仍由现有 Profile/RuleBundle/Descriptor owner 管理；不改变公共 SDK/rc.2，不为在途 #10 增加输入或评测要求。建议从已批准的精确 artifact/规则及证据归一出可信私有只读 gate descriptor，首版仅「必要组的 AND，每组内明确批准替代项的 OR」，不支持任意脚本、递归表达式、模型即时推断、自动关键路径或未知语义默认补全。以下为逻辑结构，不强制 ABI 或新增公有字段：

```ts
// Private normalized view derived from approved knowledge, not SDK input.
type GateTruth = 'satisfied' | 'unsatisfied' | 'unknown' | 'not-applicable';
interface ApprovedGateView {
  semanticRef: string;
  exactRuleRef: ArtifactRef;
  target: EntityRef;
  applicabilityRef: string; // approved finite rule + version
  requiredGroups: readonly {
    groupKey: string;
    alternatives: readonly {
      conditionKey: string;
      evidenceSelectorRef: string; // fixed approved selector, no raw query
      targetRef: EntityRef;
      requiredVersionRef?: string;
      validityRuleRef: string;
    }[];
  }[];
}
interface AuthorizedGateInput {
  // Only currently authorized condition proof; no hidden group count/IDs.
  definition: ApprovedGateView;
  proofs: readonly AuthorizedConditionProof[];
  basis: VerifiedInputBasis;
  evaluatedAt: number;
}
```

这是私有逻辑形状；仅当 definition/组合及相关证据对 evaluator 获准且无隐含泄漏时使用，不能把隐藏 condition ID 传给不获准消费者。授权 Context 负责合法证据闭包、当前语义及适用性证明；无法证明隐藏依赖的安全投影时以不泄漏的 unknown/suppressed 表达，不能用可见项数量当完整定义。PER 纯求值：适用性 unknown→unknown，明确不适用→not-applicable；只在批准规则明确 N/A 时剔除项/组，剔除后空集合不推定成功（整目标明确不适用才 N/A）。有效 OR 存在可证 satisfied→satisfied，否则所有有效项可证 unsatisfied→unsatisfied，否则 unknown；AND 存在可证 unsatisfied→unsatisfied，否则全部有效组可证 satisfied→satisfied，否则 unknown。不可比较时间精度、未知目标版本、过期/断连证据均不转成 false/true。隐藏世界等价：不得由隐藏条件改变公开结果、计数、理由、诊断或通知资格；如独立获准正式阻塞事实或独立可见充分条件足以证明，按其许可展示，不暴露隐藏原因。可证门槛不满足仍不自动等于当前业务阻塞，须有当前必须使用且无法继续的获准证据；计划冲突与阻塞、个人注意力独立。GateTruth 不写正式 State/Event，不使用模型。无法表达的合法业务关系留 unknown 并按 ED07 反馈核实；新表达能力另经 GOV003 审核。候选具体结构需用户确认，原领域语义不重开。

合成例：REQ-050 当前测试依赖目标有效版本 v2；批准 A/B 环境替代组、必需接口组。A 部署失败但 B 当前 v2 可用且接口满足→门槛满足，不推断整体交付；B 只证明 v1 或时效不明→替代组未知；两条获准替代均明确不可用且当前必须测试无法继续→有证据的前置阻塞；接口未获准且无独立充分合法证明→unknown/suppressed，不透露隐藏接口。个人 30min 容忍只影响注意力，不写企业 SLA；真正当前阻塞可按现行策略立即关注。恢复需实际所需目标满足；重试成功、用户 seen、Adapter 更新均不能单独解除。

**5. XCON-01–30 接口落点核验索引。** 下表为对既有 XCON 的逐条调用/owner、判据和原权威引用，原 §6.5.1–3 的输入/预期仍是验收所有者，不另设 ID/门槛。本轮判定是静态设计可追溯，所有实际用例仍待独立工程验证；06/16/20/24/29/30 涉及实际交付边界的路径及 H3/H4/H5 实证不可用静态索引替代。

| ID | 实际调用落点（示意） | 共同契约 | 原失败判据及恢复 | 原设计 |
| --- | --- | --- | --- | --- |
| XCON-01 | Adapter→Data · `commitReadUnit(unit)` | 原子事实/证据/occurrence/coverage/checkpoint/receipt/journal；仅已证源发生 | 事务失败全回滚；不从日期差值造事件 | C08/ED05/DD01 |
| XCON-02 | Adapter→Data · `lookupReceipt(key); commitReadUnit(unit)` | 当前授权→相同 key/digest 查回执→新写 CAS | 同摘要不重复；异摘要 conflict；旧 cp 不阻合法查回执 | C08/DD01 |
| XCON-03 | Reactive→Perception→Txn · `capture; evaluate; commitObservation` | material+predicate basis 与 dirty generation 同验 | 旧结果/旧 clear 拒绝；保留两个 occurrence 与最新义务 | DD03/PER003/005 |
| XCON-04 | Data→Reactive · `record change; capture affected basis` | 前后 membership/空谓词及权威依赖 | 往返日期两 occurrence；新增关系使原空查询失效 | SEM/DD01/03 |
| XCON-05 | Context→view · `query; read compatible projection` | 授权视图 revision 与内部 journal seq 分离 | 无关依赖可继续；隐藏提交不泄漏序号/计数 | C08/CTX04/DD04 |
| XCON-06 | Authorization→all · `invalidate; commit gate; final delivery` | 当前可信 fence；已知失效优先阻断；持久 ACK | 旧 scope/未发内容拒绝；已合法不可逆交付不承诺撤回；H1/2/3 | T05/C08/CTX04 |
| XCON-07 | Data→Reactive→Context · `readJournal; recover; openView` | 持久 head/进度；wake 非权威 | 重启/丢唤醒/缺增量重取；不退 source cp 或伪 live | ED05/DD03/04/PER003 |
| XCON-08 | Context+Perception+Binding · `readJoint; prepare/deliver` | 相关 basis 相容；pending/整份合法 stale；dirty 代次 | 新日期不拼旧风险；旧 Agent receipt 不清新 dirty | DD04/06/07 |
| XCON-09 | Adapter→Context · `read qualified coverage; query` | 来源独立质量/覆盖、授权子图 | 断连 partial/unknown；不泄漏隐藏对象或伪 complete | ED05/SEM/CTX |
| XCON-10 | Presentation→Perception · `markSeen(exact shown ref/version)` | 当前权限及实际展示版本；个人 observation owner | 仅 E1 已读；E2 保留；持续风险不解除 | PER005/006 |
| XCON-11 | Evolution→review · `submitFeedback; verifyCase` | 候选与可信核实分离 | 未核实不改 guard/active/facts | ED07/T06 |
| XCON-12 | Evolution→Control/Context · `quarantine(verified impact); read` | 依赖闭合、适用组及可证独立输出 | X/Y 隔离；L 可用；Z unknown；不暴露隐藏依赖 | C08/ED07/PER004 |
| XCON-13 | Integration→Adapter · `activate(exact approved release)` | 独立批准、持久 active pointer+generation；guard 保留 | 安装不是修复；旧执行拒绝 | ED04/06/C08 |
| XCON-14 | Evolution→Data/Adapter · `commitCorrection(plan); commitReadUnit(unit)` | knowledge/business 分离、当前输入 CAS；各自水位行为 | 旧重释不覆盖较新日期；纠偏不前移 source cp | ED07/C08/SEM |
| XCON-15 | Control→Data/Integration · `verifyAndRelease(proof)` | 当前 epoch/gen/guard/active/basis 同序复验 | 新 guard 或相关事实变化拒旧 proof；继续隔离 | C08/ED07 |
| XCON-16 | Authorization→Control/Data/Host · `invalidate; activate/correct/release; deliver` | 共同控制/写边界；实际不可逆交付 gate | 先线性化提交或先失效；无旧授权后续交付；H1–3 | C08/T05/CTX |
| XCON-17 | Integration/Evolution→recover · `lookupReceipt; recoverActive; revalidate` | 唯一持久 pointer、guard、correction proof | 各 crash cut 恢复或 fail closed；不盲重放 | ED06/07/DD01 |
| XCON-18 | Integration→Adapter/Data · `rollback(approved safe plan)` | 新 generation、保留当前真实事实/历史 | 已知错误 D1 不重启受影响能力；合法独立部分可恢复 | ED06/07/C08 |
| XCON-19 | Evolution→Control · `verifyMemberClosure` | 实例/分区/组/精确版本分别证明 | U 修复不关闭 V；离线不冒称全员已修复 | T05/ED07 |
| XCON-20 | Control→Context/Perception/Binding · `invalidate; rebaseline; re-evaluate` | 解禁后才合法投影；未发旧 payload 清理 | 不补发隔离期间原始增量；不伪 live/召回历史 | C08/CTX/PER |
| XCON-21 | Host/UI→facade · `typed handler(verified caller,dto)` | 固定 operation schema + 实际 caller/目的地/owner | 伪造 actor/approval/任意 handler 拒绝 | DD02/07/09 |
| XCON-22 | UI→owner · `confirm(previewRef,expectedVersion,requestId)` | 确认绑定 exact digest/route/scope/basis | 新请求旧预览拒绝；不静默刷新执行 | ED04/06/PER/CTX |
| XCON-23 | facade→owner/Txn · `lookupReceipt; confirm/accept` | 授权→id/digest→新命令确认 CAS；单用确认消费原子 | 丢响应返同 receipt/op；异摘要冲突；过期不当新请求 | C08/DD10.3 |
| XCON-24 | facade→owner/Host · `status/cancel/recover` | accepted≠completed；取消≠回滚；实际外发未知 | 已发生不撤销；无幂等/未送证据不盲重试 | ED05/06/07/CTX/PER |
| XCON-25 | Context · `query/traverse/evidence` | 先授权子图、字段、筛选/排序再计数 | hidden bridge/排序/不存在无泄漏；partial 非空全集 | SEM/CTX/DD04 |
| XCON-26 | Context · `query(continuation)` | 绑定 selector/sort/basis/fence/budget/expiry；可信 CAS | 相关改期重取；无关可续；重放不复制预算 | DD04/DD10.3 |
| XCON-27 | Context→Journal · `openView` | 注册 wake→一致 cut→重验 head/fence→基线 | 注册窗口提交不丢；无可靠 push 则明确轮询 | DD04/DD10.3 |
| XCON-28 | Context→Presentation · `subscribe/apply/reset` | 同 stream incarnation/epoch/base/commit digest；原子应用 | 重复去重；gap/overflow/旧回调重取；不丢后台义务 | C08/DD04/DD09 |
| XCON-29 | Authorization→Context/Host · `assertCurrent; admit` | cache/cursor/receipt/prepared/frame 皆当前许可 | 撤权拒绝；重授权不复活旧 handle；H1/2/3 | C08/T05/CTX |
| XCON-30 | Perception/Binding/Context · `markSeen; recordAcceptance; readJoint` | 回执按 owner/type/target/版本独立；实际基准相容 | UI ack 非 seen；宿主接受非模型理解；旧 receipt 不清新 dirty | PER005/CTX04/DD10 |

<a id="xcon-lost-response"></a>

**XCON-02、23、24、28、30 联合反例：任务来源已推进，客户端没有收到响应。** 适用范围为 [#161](https://github.com/LordVenatagon/dsh-worknerve/issues/161) 的双来源合成试用。下表解释各层证据能回答的问题，沿用上表契约。来源修订、工作区版本和用户已读各自独立。

| 观察到的证据 | 可以确认 | 仍需核对 |
| --- | --- | --- |
| [合成发布器](../../../packages/dsh-plugin/src/backend/task-trial.ts)处理一次更新，青禾从 13 推进至 14 | 来源可读到新的任务页 | 工作区是否已成功采集、提交或展示这一页 |
| 读单元提交返回原回执 | 同一份读取已处理过 | 再次执行“更新青禾”可能发布下一份输入，不能靠读取去重阻止 |
| 客户端收到提交版本或失效通知 | 后续工作区快照至少应到达该版本 | 是否已呈现对应任务。核对当前授权下的来源身份、修订、连接状态和工作区依据，其他来源也能使工作区版本增加 |
| 当前视图已展示青禾 14 | 这份任务已在视图中可见 | 个人已读、会话接收和其他来源的状态仍分别核对 |

[宿主](../../../packages/dsh-plugin/src/backend/nextgen-host.ts)先调用 `tasks.publish(action)`，再执行 `refreshTasks`。两步之间或提交后都可能失去响应。即使工作区仍显示第 13 版，也无法据此证明发布没有发生。

```mermaid
sequenceDiagram
    participant U as 工作台
    participant H as 试用宿主
    participant P as 青禾合成来源
    participant D as 工作区
    U->>H: 更新青禾
    H->>P: 发布下一份任务页
    P-->>H: 第 14 版可读
    H->>D: 尝试采集并提交
    H--xU: 控制响应丢失
    alt 错误地再次发布
        U->>H: 重发更新青禾
        H->>P: 发布下一份任务页
        Note over P: 第 15 版已经是另一任务实例
    else 按当前权限核对
        U->>H: 重新获取获准基线
        H->>D: 查来源进度和提交依据
        Note over H,D: 必要时只读补采，不再发布
        H-->>U: 已核实的当前结果或仍待核
    end
```

**恢复判据。** [客户端](../../../packages/dsh-plugin/src/client/workspace/viewClient.ts)在未能确认发布结果时应停止以“重试”名义再次发布，保留撤权及只读核对路径。获得新基线不代表找到了原命令的回执。只能证实当前数据时，就只说明当前数据。来源已前进而工作区落后时，由获准读端补采；来源不明时保留未知。只有可信证据证明未执行、原请求可安全幂等重放，或用户核对后明确要求下一次独立发布，才可再发。这里不要求为合成演练新增通用命令平台。

**复验。** 在[客户端故障注入用例](../../../tests/integration/nextgen-client.test.mjs)中使用相同的双源基线和真实合成发布器。分别测试 `next` 与 `task-meadow-publish`。每组从青禾 13 开始，发布成功后让控制请求立即抛出网络错误，暂不送达新快照，再模拟一次相同操作。两组均应只观察到第 14 版。若在结果未知时提示发布重试且第二次调用能推进到第 15 版，则该路径不满足 XCON-24。另验响应前已送达新快照、撤权、重连时仍为旧版以及重连后已追平四种情况。不能用超时用例代替立即断开的用例，也不能用此处的发布器试验证明 SQLite、真实宿主或企业写入行为。

**XCON-24、28、29 联合反例：报告待确认时撤权，以及重连后排期判断倒退。** 沿用 [#150](https://github.com/LordVenatagon/dsh-worknerve/issues/150) 的 Cedar 演练。以下两条路径独立验证。前者检查用户请求能否发出，后者检查客户端能否识别不相容的输入。

1. **撤权优先于报告回包。** [工作台](../../../packages/dsh-plugin/src/client/workspace/surface.ts)提供“报告交付日与验收日混淆”和“撤销合成授权”。报告控制请求未返回时，无论是否已收到待核快照，[客户端](../../../packages/dsh-plugin/src/client/workspace/viewClient.ts)都应立即清除当前视图、停止旧订阅，向宿主发出一次撤权请求。不能让普通命令的忙碌状态静默丢弃撤权。中止本地等待不撤销已受理的报告。迟到的报告成功、失败或旧帧都不能恢复显示。撤权本身未确认时保留不可见状态与明确的撤权重试入口。
2. **同一业务版本仍可发生审查变化。** [审查记录](../../../packages/worknerve/src/infrastructure/schedule-review.ts)独立推进。对同一获准范围、同一工作区版本，建立订阅时先核对 GET 已知的审查修订；静默断线自动恢复时，先核对断开前已确认的修订，再核对新 GET 和订阅首帧。已知待核时，相同的工作区版本、摘要和来源修订不足以接受较旧或缺失的审查依据。不能证明相容则停止展示并重新核对，不得把争议日期恢复为确定交付。恢复仅需保留必要的比较依据，不携带旧报告凭单或旧业务正文；不能跨主体、授权或安装实例比较局部修订号。

| 受控顺序 | 独立判据 |
| --- | --- |
| 报告先回包再撤权；或先收到待核帧，撤权后报告才返回；或撤权后报告返回冲突 | 三种顺序都发出撤权。点击时旧视图消失、旧流关闭。不能只看最终界面，须核对实际发送的命令 |
| GET 已知审查修订 2 为待核，首帧仍为 2、退到 1 或缺失；另以 1→2 为正例 | 同版待核及正常前进可展示。后退和缺失不能解除待核 |
| 已展示修订 2，连接静默后自动重开，新 GET 与首帧同时为 1、2 或 3 | 即使新 GET 与首帧彼此一致，仍不能丢掉原先已知的待核约束。相容的 2、3 应恢复可用 |

这组反例使用[客户端协议测试](../../../tests/integration/nextgen-client.test.mjs)模拟控制响应顺序和订阅帧。正常[宿主](../../../packages/dsh-plugin/src/backend/nextgen-host.ts)从当前授权视图注册观察，未证实其实际发送倒退帧。撤权命令未发出与服务端已撤权后仍交付应分开判定。正式复验须另查安装版点击、宿主收件和授权状态，不能从客户端状态推定服务端已撤权。

**XCON-25～27 联验。** 以同一获准集合区分查询、续页与持续观察。沿用 [#61](https://github.com/LordVenatagon/dsh-worknerve/issues/61)、[#62](https://github.com/LordVenatagon/dsh-worknerve/issues/62)、[#64](https://github.com/LordVenatagon/dsh-worknerve/issues/64) 的验收范围。

| 操作 | 独立预期与失败判据 |
| --- | --- |
| 同一主体仅获准 A、B、C，按日期和稳定键排序。两份输入仅隐藏桥接节点、隐藏排序值或证据不同 | 可见结果、顺序、计数和错误等价，隐藏变化不触发可观察刷新。另测获准空集与来源不全。撤权后查已有与不存在对象同样被拒，只覆盖整体拒绝 |
| 首版顺序 A、B、C，第一页 A、B。C 改期到 A 前，或只更新无关来源 | 保得住原授权切点则续得原 C，否则丢弃旧页重取 C、A、B。用新顺序从偏移 2 取 B 会重复 B 且漏 C。无关更新可证相容时应续读。并发消费同一令牌的总支出不得超过剩余额度。拒绝未知参数或界面分段渲染均不能证明续页成立 |
| 观察者收到 v1 后提交 v2，分别丢掉整个通知、仅丢快照，之后无 v3 且连接保持活跃 | 前者没有失效提示，不能依赖客户端已知版本超时。后者已知缺帧，心跳不得延长等待。两者都须在声明的恢复周期内追平或明确退出当前态并重建。另在注册、取切点、复核授权各处插入提交，检查首帧或后续重取覆盖更新 |

**丢通知反例（e6b2a45，故障注入）。** [存储](../../../packages/worknerve/src/infrastructure/nextgen-store.ts)提交成功后抑制一次通知，或单独令一个观察者在处理失效前抛错。[运行时](../../../packages/worknerve/src/composition/nextgen.ts)同日三次 `reassess()` 后受影响的观察者仍只有 v1，新查询和新订阅均为 v2。独立模拟[客户端](../../../packages/dsh-plugin/src/client/workspace/viewClient.ts)连续收到 15 次心跳，仍展示 v1。该试验未证明安装版会自然丢通知，观察时长也不定义产品时限。

**恢复责任。** [宿主](../../../packages/dsh-plugin/src/backend/nextgen-host.ts)可复用已有周期调度，由可信观察端复核授权代际和获准查询的持久依据，独立于是否启用业务时钟。失权先关闭，相容且未变时不发业务帧，有变化时在交付前复核并重取完整授权视图，无法判断时显式失效。比较依据以最后成功交付到订阅回调的切点为准，不能在回调抛错时提前推进。传输交付另验。全局版本只能用于内部筛查，不能直接向客户端暴露隐藏变化，也不能覆盖同版本的审查修订。连续复查不得重复产生未读或消费读凭单。

**XCON-30 联验：同一需求有两次变化时，四种回执各能证明什么。** 复用 XCON-08/10 的 R-101。甲已看到原日期 18 的 E1，宿主收到对应上下文 G1。暂停 E1 的已读提交与 G1 接受回执。正常来源把日期改到 20，产生另一条可见变化 E2 和待更新的上下文 G2。这里 E1、E2 是不同业务变化，不把同一条变化的证据补全算成第二次到达。

| 恢复顺序与对照 | 分别核对的结果 |
| --- | --- |
| 仅恢复界面交付确认，再单独放行甲的 E1 已读并重放一次 | 交付不产生已读。若 E1 仍可见且获准，只有甲的 E1 消失且只通知一次。E2 与乙的记录保持。另在发送前撤权，旧代次不得产生新已读 |
| 交换 G1 接受回执、旧制品校验回执与 E1 已读的先后 | 宿主接受只证明对应交付。校验只证明对应制品与依据。任一顺序都不能清 G2、解除持续风险、替代个人已读或启动模型。另以相容的 G2 接受作正对照，按 Binding 自身规则收敛 |
| 读取日期 20 时只提供日期 18 的派生风险，再交付相容的新结果 | 先展示当前事实并标记派生待定，或使用仍获准且标明过期的整份旧视图。禁止把旧风险作为日期 20 的当前判断。新结果到达后按相容依据展示，保留 E2 的独立已读状态 |

**判定依据。** [存储侧 markSeen](../../../packages/worknerve/src/infrastructure/nextgen-store.ts) 对格式合法的重复、缺失和命中凭单均可返回 true。验收须查实际剩余记录、通知次数和主体代次。[客户端](../../../packages/dsh-plugin/src/client/workspace/viewClient.ts)本地去重不能代替持久化证据。以 e6b2a45 的原函数在 Node 24.24.0 内存 SQLite 最小两表上隔离复核，依次提交 E1、重复 E1、乙、另一代次、不可见、缺失凭单，撤权后再提交 E2。仅删除 E1 且只通知一次。该试验以不同凭单为前提，未覆盖凭单生成、同一变化补全、宿主交付、Binding 和校验流程。跨域复验须另留各 owner 的前后状态、实际交付依据和模型调用次数。

**6. 贯穿业务控制流（原 R-101/REQ-050 合成反例复用）**：R-101 在源已证连续改期 18→20，U-A/cp40、E7/G3/K5 → Runtime 受控采集/校验 → commit C81/cp41/J81 与 occurrence EV-1 → Reactive capture B1/D9 → Context 取合法当前 20 → Perception 纯求值与原子观察提交 → joint view 当前事实与相容派生；未完成求值先 current facts+pending，Atlas 原位呈现合法变化。源再改期 20→22 后，C82/EV-2 独立；B1/D9 迟到不能覆盖 D10，seen EV-1 不吞 EV-2，Agent receipt A9 不清 D10。断线后基线取最新 22，不补造 live；已知撤权拒绝旧 scope/frame/delivery，若重启只证明当前授权及基线则不声称全历史连续。随后核实 D1 门槛映射错误：设置 affected guard→D2 独立批准/安装 fresh generation→合法 correction CAS（不推进父水位、不覆盖较新真实 22）→独立验证当前 proof→guard release→合法重取/重算；若验证前新源输入/guard/epoch 到达，旧 proof 拒绝、仍隔离；独立可证 L 与其他成员继续。业务事实、知识纠偏、观察提醒、Agent 执行与 UI 状态分别保留身份与回执。该链不运行模型，不要求新的工作流服务。

**7. 退出判定与证据。** 本轮逐条复读 XCON01–30 并核对原 C08/PER/CTX/软件端口，明确共享 owner、事务、basis、错误、有限门槛与恢复；以手写 JS 真值函数与 11 项明确预期执行有限 AND/OR/空/unknown/N/A 对照（11/11），仅为桌面逻辑检查，不是独立 oracle 或实际 XCON 运行。TD03/04 有进一步静态设计证据，TD05/06 有原场景/负例覆盖但未执行，TD07/08 仍开放：J02 A–G、J03 私有结构与重大契约待明确批准，H1/H2 实际可信交付线性化及 H3 同 owner 事务/H4 ABI 隔离/H5 性能待实证；完整历史图表、引用及独立接手仍开放。未运行仓库 tests、真实宿主/企业/DB、图渲染；未改正式领域协议、发布门槛或工程任务，未接触 #10 隐藏 oracle。J04 按已确认骨架先行方向重排工程建设建议，受阻路径单独 gate，不复活 #17–20/#24–26。J05 复核原 FR/P2/EP/H/XCON 和 T-DoD；本次不宣称整体 Theory Complete、Task Ready 或验收通过。
