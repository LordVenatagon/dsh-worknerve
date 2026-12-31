# WorkNerve — 软件详细设计（现行阅读版）

**设计状态：Accepted baseline / 2026-12-10；理论退出结论及生效条件见 §7。** 用户明确整体接受 F1–F5，以本 J06 和 DD-01～12 为正式工程设计基线（批准所依据的 main：`b2f11870e54c0eb91c27f57963d0d3be81fb80b4`）。批准范围仅为 §5 所列设计原则及有界实证出口，不冻结具体依赖/ABI、未证宿主能力或渲染器，不授权 M0/M1、真实接入或发布。原领域权威、验收和 #10 独立边界不变。后续重大修订遵 GOV-003。

[项目文档导航](../../README.md) · [产品路线](../../PRODUCT-ROADMAP.md) · [完整历史讨论、审计和图表](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/research/SOFTWARE-ARCHITECTURE.md#j06)

## J06

### 1. 产品范围与核心闭环

同一份可信业务事实同时服务「给人看的需求时间地图」与「给 AI 用的 DSH 会话上下文」（单企业、多平台、成员独立身份与权限）。2026-12-31 维护者修订：企业级 Adapter 与系统级 Adapter（[ADR-0006](../../adr/0006-system-level-adapter.md)）同步建设；纳入事件驱动自动会话与企业授权下的两层可控写操作；日常后台同步、求值与权限判定保持零模型调用，工作坊探索、本机扫描与事件驱动会话可由内网允许的大模型辅助。其他宿主、其他 Agent 与多企业并行观察仍在第二大版本评估。最新产品边界以 [PRODUCT-ROADMAP](../../PRODUCT-ROADMAP.md) 及 [ADR-0005](../../adr/0005-enterprise-adapter-foundation-and-workshop.md)～[ADR-0008](../../adr/0008-worknerve-rebaseline-architecture-and-closure.md) 为准。

### 2. 目标架构与权威

六域模块化可信业务核心、四共享内核、单一 composition root、受控扩展与 DSH 原生装配。不是微服务、通用工作流、通用权限或动态事件总线。Data/Transaction/Authorization 共用可信线性化边界但保留逻辑所有者；Integration 与 Evolution 分离审批和修复；Context 不 import Perception evaluator。下图是运行协作，不是 import DAG。独立可信进程优先验证仍为候选，不能以进程边界冒充恶意代码沙箱。

```mermaid
flowchart TD
 subgraph HOST[DSH native host]
  UI[Atlas / authorized professional surfaces]
  AG[Native agent and session]
  H[Host bridge / supervisor / actual delivery gate]
  UI <--> H
  AG <--> H
 end
 subgraph CORE[One trusted WorkNerve runtime - preferred separate process candidate]
  F[Typed capability facade]
  IN[Integration]
  AD[Adapter]
  CT[Context]
  PE[Perception]
  BI[Binding]
  EV[Evolution]
  AUTH[Authorization / trusted control and guard]
  DATA[Data / thin transaction coordinator]
  RE[Reactive change coordinator]
  DB[(SQLite candidate)]
  F --> CT
  F --> PE
  F --> BI
  F --> IN
  F --> EV
  IN --> AD
  AD --> DATA
  CT --> DATA
  CT -->|authorized evidence input| PE
  BI --> DATA
  PE -->|owned observations / receipts| DATA
  DATA --> DB
  AUTH -->|ordered fences / guard| DATA
  DATA -->|durable journal| RE
  RE --> CT
  RE --> PE
  PE -. knowledge gap .-> EV
  CT -. authorized feedback .-> EV
  EV -->|verified correction / approval requests| IN
  EV -->|verified impact / release evidence| AUTH
  EV -->|verified correction| DATA
 end
 X[Controlled executor / approved exact artifact]
 S[Enterprise sources]
 H <-->|verified caller, scoped DTO, actual handoff evidence| F
 AD <-->|bounded acquisition and mapping| X
 AD <-->|trusted broker / permitted operation| S
```

| 权威 | 职责及不可越界 |
| --- | --- |
| 外部来源 | 正式业务事实及 ACL；本地映射/模型不创造来源事实 |
| Integration / Adapter | 精确制品与实例治理 / 采集、读单元、水位及覆盖；输出未受信候选 |
| Data / Transaction / Authorization | 可信事实、证据、身份、解析与 occurrence；同序短事务及当前许可、fence、guard |
| Reactive / Context / Perception | 持久重算义务 / 合法投影与查询 / 个人策略、观察、影响及交付资格 |
| Binding / Evolution | 可信关联、实际归因与活动 / 核实反馈、修订及验证，安装不等于修复 |
| Presentation / DSH | 观察与交互、宿主适配和实际交付，不持第二事实或权限权威 |

详细依赖 DAG、包边界、数据和调用契约见 [STRUCTURE](STRUCTURE.md)，六域四内核实际位置见 [packages](../../../packages/)。

### 3. 现行技术与工程结构

已确认 TS-first、现代稳定/LTS 版本、Node26 LTS 首选 / Node24 兼容备选、SQLite/node:sqlite、pnpm workspace + catalog、M1 轻量 Nx、必要时才增加额外复杂度。Effect 4.2.x stable core 优先验证内部运行编排，窄 typed repository 首选候选；Effect SQL 只在显著净收益后采用。React/宿主原生装配与授权 ViewClient，DOM/SVG/Motion 和 PixiJS 对照，Canvas2D 比较。完整技术清单、状态、替代条件及 H1–5 实证见 [STRUCTURE §12](STRUCTURE.md)。不锁定未经实证的 ABI 或 renderer。

**2026-12-31 内核与兼容对齐（见 [ADR-0007](../../adr/0007-worknerve-formal-kernel.md)、[ADR-0008](../../adr/0008-worknerve-rebaseline-architecture-and-closure.md)）：** 数据主干收口为精简只追加事实账本（入库/业务/查看三时间分离）+ 四档健康灯 + 单层确定性投影；研发期解绑旧 R-101 回退与像素比对，同事试用前补齐外部摘要锁定与原 P2 体验等价验收。

工程接手从现有四个工作区包开始。[根构建](../../../package.json)已用 Nx 编排，[工作区](../../../pnpm-workspace.yaml)管理 contracts、worknerve、presentation 和 dsh-plugin。先用 `pnpm architecture-check` 检查依赖边界，用 `pnpm dev:harness` 复现插件装配与授权读取。独立预期是甲只见 R-101，乙只见 R-102，两者都看不到 internalNote。该夹具不代表真实企业授权。

M1 技术基础和 M2 单写入者合成链已获阶段验收。范围、证据与后续门槛由 [J04/J05](ENGINEERING.md) 维护。多写入者、实际撤权交付和生产迁移仍需各自实证。旧 SIM03/04 按[历史验证说明](../../../verification/legacy/sim03-04/README.md)隔离复现，禁止以旧根配置替换当前工作区。

### 4. 贯穿业务及联合契约

- Adapter 由获准来源读取，经可信校验，当前授权后查同 key/digest receipt，只有新写才复核 exact refs、fence、checkpoint、完整 basis；短事务一次写事实/证据/引用/occurrence/coverage/checkpoint/receipt/journal，提交后尽力唤醒。取消、丢响应不等于回滚。
- Context 只查询获准子图，基准包括 material、predicate、absence、成员竞争、时效等；相关变更须拒旧结果。Reactive 可合并 dirty 重算，不吞真实 occurrence。Perception 以相同输入纯求值，自己的 observation/episode/intent/receipt/progress/due 原子提交，不动源水位。
- 以 R-101 改期 18→20→22 为公开贯穿业务。两次来源已证变化独立保留，迟到旧 basis、旧 seen/Agent receipt 不清新义务；断线/缺 delta 重新取合法基线，不能伪造实时。组合视图仅在相容 basis 下送达，否则 current facts + pending/unknown 或整份仍获准的旧一致视图。已知撤权不使用旧数据。
- 宿主实际不可逆交付必须与相关失效共同排序；提前检查后跨 IPC 排队不是证明，H1/H2/H3 未证即阻断对应敏感路径。知识纠偏 D1→D2 必须核实影响、精确批准、合法 correction CAS、独立证明与 guard release，安装不等于修复；不覆盖较新事实或推进源水位。

上述是共享行为的阅读导引；精确输入输出、事务顺序、有限 AND/OR 门槛、错误/恢复与 XCON01–30 的唯一详细正文为 [J03 / DD10](STRUCTURE.md#dd-10)，原 C08/PER/CTX 继续有效。

## 领域与共享内核详细设计

详细设计按现有 DD 编号维护，不为阅读方便而复制接口或图表。下列为直接定位路径，J06 负责统一状态、跨域约束和退出判断。

| 模块 | 详细设计入口 | 主要工程职责 |
| --- | --- | --- |
| Data / Transaction | [DD-01 · §14](KERNELS.md#dd-01) | 事实、身份、关系、原子提交、持久化与恢复 |
| Authorization | [DD-02 · §15](KERNELS.md#dd-02) | 可信授权、读/交付边界、撤权 |
| Reactive | [DD-03 · §16](KERNELS.md#dd-03) | 持久变化、依赖、失效、增量求值 |
| Context | [DD-04 · §17](BUSINESS-DOMAINS.md#dd-04) | 合法业务投影、查询、分页、订阅 |
| Adapter | [DD-05 · §18](BUSINESS-DOMAINS.md#dd-05) | 采集、映射、执行、检查点及覆盖 |
| Perception | [DD-06 · §19](BUSINESS-DOMAINS.md#dd-06) | 个人策略、影响、观察、交付资格 |
| Binding / Host | [DD-07 · §20](BINDING.md#dd-07) | 原生身份、关联、会话定位及活动 |
| Integration / Evolution | [DD-08 · §21](INTEGRATION-EVOLUTION.md#dd-08) | 企业资产、制品、知识反馈、Skill、模型观察 |
| Presentation / Atlas | [DD-09 · §22](WORKBENCH.md#dd-09) | 观察引擎、交互、前端状态、宿主融合 |
| 跨模块契约 | [DD-10/J03 · §13.6.5](STRUCTURE.md#dd-10) | 共享接口、跨域执行、权限与一致性 |
| 工程迁移与建设 | [DD-11 / J04](ENGINEERING.md#dd-11) | 骨架、工程依赖、并行与合流 |
| 测试与交接 | [DD-12 / J05](ENGINEERING.md#dd-12) | 独立预期、测试门槛、失败判据与交付证据 |

### 5. 正式基线决策（F1–F5 Accepted）

已确认的方向不重复批准。2026-12-10 用户明确整体接受下表 F1–F5，作为正式软件工程设计基线。表中候选、备选及验证条件按原含义保留，不把具体版本、接口签名、安装、任务、发布或未实证能力包含在确认中。

| 组 | 已批准的最终原则 / 对应现有决策 | 未被本组批准的内容 |
| --- | --- | --- |
| F1 结构与技术机制 | J02 A–G；六域模块化单体、Data + 薄 Transaction、薄 Authorization、可靠 Reactive、静态 facade/装配；§12 已确认现代版本策略、TS-first、Node26 LTS 首选 / Node24 兼容备选、SQLite / node:sqlite、集中依赖治理与 M1 轻量 Nx；Effect 4.2.x 为目标方向，稳定核心优先的内部编排与窄 typed repository 已确认优先验证方向，原生机制为对照备选、Effect SQL 仅证显著净收益时采用（§14.6.3）；§16.3 初始有界 journal prefix 与纯 TS 重算、§22.7.2.1 原生 IPC/授权 ViewClient 为技术候选；DSH 管理独立可信进程优先验证（进程内可证备选） | 驱动及 Node 的实际版本/API/安全与可靠性、IPC/真实宿主、最终部署、库和依赖准入仍 H1–5/DP；不重新比较已确认的默认驱动方向 |
| F2 统一契约与安全 | J03 §6.5.4、DD01–05 的共享接口：唯一可信 Control/guard，窄 owner ports、read-unit 原子提交、完整 material/predicate basis、dirty/journal/receipt 分离、当前授权、相容 joint view、固定命令与订阅、有限必要 AND/替代 OR 私有门槛结构 | 不改 rc.2/既有 SDK ABI；DP01 实际 codec/迁移及 H2/H3 真实边界仍须证明，未证 Delta/敏感交付不得 Ready |
| F3 业务与产品实现 | DD04–09 各原审计表 BC/PE/HB/IE/DD09：Context 是授权投影，D1 合法显式工具先行，D2/D3 仅在证明后；确定性感知与精确个人观察、正常零模型调用；原生身份/归因、实际 sink 当前准入与有界授权 view（§22.7.2.1）；企业知识精确批准、安装≠修复；Atlas 核心骨架及等价增强，DOM/SVG/Motion、PixiJS 对等 Render Lab，Canvas2D 对照 | 不批准具体 renderer、未证宿主通道、R3 执行、自动企业写入、未来域或大模型画像决策 |
| F4 工程组织 | J04 M0–4 与 K/B/X、统一骨架及最早 R-101 纵向合流、共享 integrator、#10 独立，至少三个真实公共平台（GitHub #5 先行，后续候选经实证批准） | 不创建/启动任务，不分人、不授权代码/真实网络/部署，不复活取消任务 |
| F5 验收 | J05 L1–6、XCON01–30、FR01–13/EP01–08/H1–5、FR 的 P2 全37项逐 ID 等价/更强候选判据及独立 oracle、真实环境、原验收覆盖和历史证据保留 | 具体量化阈值、替代实现实测及用户验收另定；不宣称测试 Pass，不改 #10 |

### 6. 开放风险与失败出口

| 分类 | 内容 / owner | 退出与失败路径 |
| --- | --- | --- |
| Design decision（已关闭） | F1–F5 用户于 2026-12-10 明确批准 | 现行设计基线生效；具体候选仍按原实证出口；重大变更按 GOV-003 |
| Compatible implementation / validation Open（P01 设计准入 Accepted） | DP01 实际 rc.2/C08 codec、所有集合/消费者、ABI 及迁移；K/B | 9 集合、引用闭合、序列/epoch、旧 codec/兼容 ADR 与新授权基线；未证 Delta/共享 ABI blocked，允许安全 snapshot 及合成骨架 |
| Architecture Risk | H1/H2/DP02 实际 DSH caller/route/retention/IPC 与撤权-交付排序；X/K | 真宿主 gate、单 owner、失效及恢复证据，失败禁对应交付并按 GOV003 复审拓扑 |
| Probe / Architecture Risk | H3/DP03 SQLite/Windows、WAL/实际驱动、持久 fence/receipt、迁移与恢复；K/B | 真实事务故障/恢复与 single writer，失败阻断生产写入/更换驱动或拓扑 |
| Probe / Trust | H4 #10 exact ABI 与 ED06 真实 executor/制品信任、R2/R3；B/K | 独立结果、真实权限与隔离；未证 R3 禁止；不能拿普通子进程当安全沙箱 |
| Probe | H5/DP04 Render Lab 及真实 DSH 并发/P2/长期资源；X/B/K | 真实同场景旧/新证据，用户确认体验/预算；未达不删能力 |
| Handoff evidence | §7 所列组合候选与最终合入版本可能不同 | 设计所有者按变更复核受影响的契约、图和引用。可追溯范围以仓库图源为限，未核实的历史会话内容不计入覆盖 |
| Deferred | 未来任务/动态工作流/多宿主，实际企业授权与发布 | 按原产品阶段、真实环境与独立权限，非本轮增加的理论前置 |

H/DP 只阻断受影响的真实能力，不应阻断已获授权且不依赖它的独立合成工作。2026-12-10 用户确认 [GOV-001 §4.1](../../DEVELOPMENT-GOVERNANCE.md#41-工程反向反馈与分级设计变更gov-001) 和 GOV-002 §8.4 的工程反向反馈及局部重开机制；F1–F5 是现行基线而非永久冻结，工程证据可触发分级修订。此治理修订不自动关闭本节风险、TD03/07/08 或授权 M0/M1。未证真实 ABI、权限、隔离、持久性与交付不得降级为假成功。

### 7. T-DoD 正式退出

**维护者决定（2026-12-21）。** 已确认 DD-01～12 最终合流与理论收尾。#171～177、#179、#181 全部合入且主线组合复核通过后，首版感知范围的详细设计状态为 **Theory Complete**。工程缺陷、真实接入、H/DP 实证及发布验收仍按原事项独立处理。

| TD | J06 审阅状态 | 证据及剩余动作 |
| --- | --- | --- |
| TD-01 | Pass（静态范围审查） | 产品路线、当前/后续/非目标明确，无范围扩大 |
| TD-02 | Pass（静态设计与决策） | J02 F1–3、原六域/DAG/运行图与 J03 所有权。M1 依赖门禁证据见 J04，新增路径仍须复验 |
| TD-03 | Pass（设计层，维护者已确认） | C08、DD01–10/J03。P02 独立复核了 DP01 的授权、同流回执、写入基准与迁移顺序，见下方反例。生产迁移、跨消费者 ABI 和敏感交付仍按原门槛验证 |
| TD-04 | Pass（静态行为设计） | DD01–10 时序/状态机、XCON、R-101 及撤权/纠偏反例；实际 H/DP 风险仍开放，不是工程 Pass |
| TD-05 | Pass（静态样例与对照） | R-101/REQ-050、异构/权限/ABA/纠偏、§1–12/Phase II/J02 固定上游对照，未声称运行上游 |
| TD-06 | Pass（静态验收设计） | L1–6、XCON30、FR13/EP8/H5、原 P2 37逐项及独立 oracle 已有设计；F5 已批准，实际试验按工程授权，不代表测试通过 |
| TD-07 | Pass（设计层，维护者已确认） | F1–F5 与 DP01 准入已批准。P02 在首版感知范围内未发现新的重大决策。H/DP 实证仍约束对应能力，禁止由有限试用推断真实平台或发布通过 |
| TD-08 | Pass（组合合入并复核后生效） | P02 独立接手审查已完成，§3 与 J04 已纠正工程状态。候选图源和引用已核对，最终主线组合及 CI 证据见 [#181](https://github.com/LordVenatagon/dsh-worknerve/pull/181) |

**P02 独立接手复核（2026-12-21）。** 基准 [9ea99ee](https://github.com/LordVenatagon/dsh-worknerve/tree/9ea99ee09c37a5319bd8987487c0763e16241048)。[候选版本与复核证据](https://github.com/LordVenatagon/dsh-worknerve/pull/181)记录各卷来源及合成方法。未参与起草的审查者只读核对原契约、实际实现和公开验收记录。复查结果仅适用于当前详细设计与有界验证路径。

- **命令与 Delta 重试分别验证。** 按 [DD01](KERNELS.md)，同流 7→10 提交后已推进至 12，获准的原字节重试返回原回执，当前版本仍为 12，原生成时间不变。同 ID 改有效内容冲突，新 ID 仍以 7 为基准需重取，撤权后即使字节相同也拒绝。先校验新写基准会误拒重试，先回放回执会泄露撤权前结果。另在合成发布器模拟提交后丢响应，按提示再次发布会从 14 进入 15。按 [J03](STRUCTURE.md) 验证命令恢复，不能借用读取去重证明通过。
- **封存与真实接入。** #21 的旧构建、锁和检查配置与当前四包冲突，保留 #10 隔离，FR05/EP03 仍由原验证者承接。[#5 的有限试用](https://github.com/LordVenatagon/dsh-worknerve/issues/5#issuecomment-7887324890)不覆盖 EP01/02 或 FR12/13。此次没有运行真实平台、生产迁移或完整工程验收。

**历史证据：Final Repository & Engineering Readiness 静态核查（2026-12-09；当时状态，现行决策与 TD 状态以上表为准）**：起点 `c73547aceadbed59e019b9c476e2af447e558a54`，迁移与开源基础提交 `526daed2931f9508cec350126287d71aa93a6fb3` / `add26e7d32ec58f4f8f1d3e0e9e6305d192206ac`。J06 已迁至正式架构目录；八个软件设计卷的 98 个 Mermaid 图源逐块原样对照，DD01–12 显式 ID 均在，原路径保留 205 个兼容锚点。对 add26e7 的 17 个导航/设计/贡献/安全 Markdown 文件静态核验 513 个本地目标、其中 233 个可在同一批解析标题/显式锚点的 fragment，无缺失；另 16 个 Adapter/契约/交接历史与现行 Markdown 文件的 249 个相对目标无缺失。此前 14 个领域/路线相关文件的相对目标检查亦无缺失。上述是限定正则、Git tree、GitHub 风格标题近似解析的静态证据，不等于浏览器跳转、所有相对/外部链接、Mermaid 渲染或独立 Agent 验收；历史图全覆盖尚需核实。F1–F5 保持待用户联合确认，TD02/03/06/07/08 保持 Open。M0/M1 与正式开工边界见 [J04 B](ENGINEERING.md)；本轮没有安装依赖、运行构建或实测目标宿主。

**独立接手视角静态演练（Final Readiness，基准 `396d1a750f79b0deba961c080fe9da138710de68`）**：以只读仓库交接者角色重新核查 GOV001/002/003、AGENTS、J06、七个 DD 卷的 owner、J04/J05 及 #1/#2/#5/#8/#10/#16/#23/#28/#29。结论不是外部独立 Agent 实测，未执行目标工程。

| 交接问题 | 可定位答案及判定 |
| --- | --- |
| 做什么、不做什么 | J06 §1、产品路线和 AGENTS；当前 Connected Perception，不提前建设任务工作台/其他宿主，不新增业务权限。 |
| 首个交付从哪里开始 | #2 的共享骨架候选，DD11 J04 B/B.1/B.2，M0 后 M1；M2 才实施实际 R-101 事实提交/感知链；#10 不受本轮改变，#5 真实读取另授权。 |
| 谁拥有状态、如何组装 | DD10 J02 A–G/J03、DD01–03；单一可信 Control/transaction owner、窄 facade/ports、当前 fence/guard，域不直接访问其他 owner 实现；该历史审查时 F1/F2 待确认，现已批准。 |
| 如何失败、撤权及恢复 | J03/XCON、DD01–09：receipt/journal/due 与实际 delivery gate，scope 不是 ACL、未证 Delta 用合法 Snapshot、安装不等于修复、未知不伪造；H/DP 失败出口仍约束真实路径。 |
| 如何独立判对错 | J05 L1–6、原 C08/PER/CTX/ED、XCON01–30、FR/EP/P2 独立预期；M1 两主体两需求、unsupported/取消/关闭/重启；该历史审查时 F5 待确认，现已批准；测试与目标环境未运行。 |
| 哪些不得由 Agent 自行决定 | F1–F5、协议 ABI、实际授权/外发、信任隔离、重大体验替代和发布；工程局部可逆选择可按授权实证。 |

历史图源追加核对：与 806401e 的七个软件设计卷对照，六卷图源全部一致；STRUCTURE 的 21 图中有 4 个在更早整理中转至固定历史版本。其中旧推进流程、早期 Effect-first 总组合图和进程内原首选拓扑保留于原定位（不重新升格为现行），仍适用的内部 Effect 编排候选图原样恢复至 STRUCTURE §12；现行八卷共 99 个 Mermaid 图源。J06 原总体图另保持原样。抽取八卷各一图尝试本地 Chromium 渲染，访问本地测试页被环境策略拒绝（ERR_BLOCKED_BY_ADMINISTRATOR），没有实际 Mermaid 渲染结果；不绕过环境限制，不声称渲染通过。所有历史会话图的全覆盖仍不能由当前证据证明。上述静态交接补充不批准 F1–F5、不关闭 TD02/03/06/07/08，也不授权开工。下一步集中用户确认及独立交接/剩余渲染，按 GOV002 退出。

**历史证据：批准前最终联合静态复核（2026-12-10，基准 `0a3b0c87f533c2207da062f7e09ac0cae1141f5f`）。** 建议按 §5 原 F1–F5 一次性批准其设计原则与有界实证出口，不锁库/ABI、不扩展当前范围、不授予 M0/M1 开工；未取得明确批准前原状态不变。再次以接手者视角对照实际 workspace、19 个产品 TS 文件及 30 条静态 import 边，未见未解析、环或直接 client→core import（限定静态扫描，不是构建、bundle 或安全证明）。实际 composition 仅结构 owner 清单、probe lifecycle 与 unavailable；公开 integration smoke 仅结构/启停，不是合成授权业务；架构负例仅调用规则函数，尚未把违规源码送入真实检查器，且解析器未完整覆盖 side-effect import/alias/barrel/dynamic 等路径。M1 依 J04 B.1 已规定的真实正反例补齐，不新增验收门槛。本地环境 Node22.16.0、无 pnpm，公开 git ls-remote 因 DNS 失败，未完成干净 checkout、目标版本安装或独立工程执行；无独立 Agent 调用能力，仍未完成实际独立接手/渲染，不用同一 Agent 静态复审替代 TD08。TD01/04/05 保持静态 Pass；TD02/03/06/07/08 保持 Open，DP01 的兼容设计及真实 H/DP 路径按 §6 处理。T01/T05/T06 原 owner 的正式退出不因本次联合复核自动关闭。仓库治理与权属仍见 [统一导航 §5](../../README.md#5-仓库资产与证据维护) 和 [CONTRIBUTING](../../../CONTRIBUTING.md)。

**历史证据：2026-12-10 收尾复核（基准 `556c604d2519635962d2fe9d58697ddd62c5b17c`）。** 历史资产许可静态清单见 [CONTRIBUTING](../../../CONTRIBUTING.md)，当时权属证明及嵌套 ZIP 核查仍 Open，未写 LICENSE；现行项目级许可及剩余核查以 CONTRIBUTING 为准。DP01 已复核 rc.2 的九集合、两份历史 Store、P2.1 和 #4/#9 SIM03/04 Snapshot 路径，并在临时 Node/Python 环境完成 14/14 有限逻辑键编码样例比较；[DD01 DP-01](KERNELS.md#dd-01) 记录兼容路径及失败边界。没有生产 codec、完整消费者/旧 oracle 回归、真实迁移或授权集成证据，TD03/07 仍 Open；不把本轮样例视为完整协议测试。TD08 独立接手和图渲染仍未完成；M0/M1 未授权。未改变已批准 F1–F5 或原领域权威。

**P01 最终理论收敛审查（2026-12-10，基准 `57ef381fe31b6ea1acbe37b6f4b86bd42c720abb`）。** 复读 GOV001–003（含新反馈/重开）、C08、rc.2 Schema/validate.py、T01 V01–11、T05 J01–08、T06 E04、J03 XCON 与 J05。已批准 F1–F5 不再重复批准；T01/T05/T06 原表中相应 TD02/06 的旧审批缺口已按实际设计证据复核更新。当时唯一共同设计候选为 DD01 DP01（见 [KERNELS](KERNELS.md#dd-01)），补足实际 Schema 不约束 key 编码及 Delta 缺 generatedAt 的消费边界、重放与迁移预期；候选在该次复核时未获单独确认，不修改 C08/Schema。2026-12-10 用户明确接受该设计准入方案（批准基准 `027c509308912062ded31f2124e95e8c701418c3`）；P01 决策收敛完成，进入 P02。由 P02 对设计及独立验收路径进行反证；若无重大缺口，按 GOV002 关闭适用设计项，而将生产 codec、完整回归、H1–5/DP01–04 作为有界工程验证，仅阻断受影响能力。未运行工程、完整图渲染或独立 Agent；不宣称正式退出或授权 M0/M1。T02–04 原 Theory Complete 不变；T01/T05/T06 正式退出仍由各原所有者关闭。P01 已完成设计决策收敛；TD03/07/08 仍待独立反证及适用退出复核，不把批准当作验证通过。P01–P03、独立接手方案与此前审计细节见[固定历史 J06](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/research/SOFTWARE-ARCHITECTURE.md#j06)。未实际运行独立 Agent、完整 Mermaid 渲染、全部历史图覆盖或目标环境验收；文档整理不改变上述判定。工程实施、任务状态以 [AGENTS](../../../AGENTS.md)、[GOV](../../DEVELOPMENT-GOVERNANCE.md) 与 [Issues](https://github.com/LordVenatagon/dsh-worknerve/issues) 的实际授权为准。


**P02 接手者视角静态复核（2026-12-10，基准 `cbb45da3b86c46ab4ca11336c0bba9278cb14da7`；非独立 Agent 审查）。** 复读 GOV001–003、AGENTS、J06、C08、DD01–12 的相关接手入口与 J04/J05；对照实际 root package.json、workspace、tsconfig、四个包、composition、backend/client 与现有两份结构测试。当前明确为 pre-M1：结构探针只枚举 owner/lifecycle 并返回 unavailable；静态规则函数负例不等于真实违规 import/bundle 拒绝，缺新 lock、完整 build、正式工程 CI 属 M0/M1 实际交付，不作额外理论前置。两批各八份核心/领域 Markdown，基于完整 Git tree 的有限正则相对路径校验共 277 个本地目标、51 个批内 fragment，无发现缺失；34 个跨批或批外 fragment 未在该检查解析，未实际点击页面。两批计 123 个 Mermaid fenced 源码（含治理和领域图），仅计数，未验证渲染或全部历史会话覆盖。DP01 发现合法重试与新 baseRevision 校验的潜在顺序歧义，已在 DD01 DP01 准入段依据 C08/XCON02/06/28/29 补明当前授权→同流回执去重→新提交 CAS/原子 apply，撤权优先及旧重试不倒退；不改变已批准公共语义、不运行生产 codec。此轮有限静态范围未发现另需用户作出的重大产品或架构选择；TD03/07 的设计证据已具备供独立反证，不提前将 Open 改为正式 Pass。TD08 仍须独立接手、适用图/引用核查及用户退出确认。没有独立 Agent 调用能力，不能把本审查冒充 Codex 的独立结论。

**P02 独立接手执行说明（供新 Codex 会话，仅只读审查，非工程开工）。** 从当前 main 固定 SHA，读 AGENTS/GOV、产品路线、J06/DD01–12、J04/J05、FR/EP 及实际源码、#2/#10/#5 和开放 PR 的公开记录；不提供前序聊天，不预设通过结论，不接触 #10 隐藏 oracle。独立输出 TD03/07/08 的 Pass/Open/N/A 证据及反例，按“设计缺口 / 工程实证 / 普通实现”分类，列出每个阻断的 owner/依赖/最小处理和可继续切片。重点检查 DP01 重试、授权、迁移，M0/M1 的包边界、最小合成业务、真实正反例和合流 #10 的根配置冲突；实际检查图与链接、报告未运行项目。仅提供审查报告，不创建/激活任务、不改源码、不合并、不访问真实企业、不自行冻结 ABI。可复用已有关联 Issue/PR 或交接返回报告；最终状态由用户确认并归档，若发现重大缺口仅按 GOV001/002 局部反馈复审。
