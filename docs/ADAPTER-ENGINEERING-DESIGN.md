# T02 — 智能 Adapter 工程设计与成果入口

状态：**Theory Complete（2026-12-06）**。用户确认 C01–08、图表归档及正式退出。以 [最终 T-DoD §9](adapter/T02-HANDOFF-REVIEW.md#9-正式理论退出记录final--theory-complete) 为退出记录；[固定版本](https://github.com/LordVenatagon/dsh-worknerve/blob/193eb85219436936235ffad033c5be3d4c0ea4d8/docs/adapter/T02-HANDOFF-REVIEW.md) 包含全部设计资产 blob SHA、TD01–08 证据及限制。理论通过不代表工程通过；现行工程状态以 Issue 为准，#4/#9 已验收，#10 保留原独立验收，#11–14 Deferred。

## 1. 阅读入口与权威关系

> 待评审提案：[平台插件、Adapter Workshop 与企业制品的复用边界](adr/adapter-workshop-boundaries.md)（Proposed，未改变 T02 已确认契约、实施范围或验收条件）。

- 产品范围与全局约束：[产品路线](PRODUCT-ROADMAP.md)、[GOV-002](DEVELOPMENT-GOVERNANCE.md)、[FR](FIRST-RELEASE-GATES.md)、[Architecture Baseline 1.0](../baseline/architecture-baseline-1.0/Architecture-Baseline-1.0.md)、[rc.2 schema](../reference/S1-RC02-05/schemas/protocol.json)。
- 产品与架构评审：[关键设计节点报告](adapter/T02-DESIGN-REVIEW-REPORT.md) → [ADP-001–007](ADAPTER-ARCHITECTURE.md)。报告用于评审，不是独立规范。
- 工程实施：[统一工程契约 C01–08](adapter/T02-INTEGRATION-CONTRACT.md) → 按任务读取下表对应 ED → [验收矩阵](adapter/T02-ACCEPTANCE-MATRIX.md) → 获准 Issue。
- 归档/证据：[图表索引](adapter/T02-DIAGRAM-INDEX.md)、[最终交接审查](adapter/T02-HANDOFF-REVIEW.md) §9。原轮次 Proposed/Open 与旧选型仅为历史；已确认统一契约解释 ED 之间的共享行为差异，不取代详细设计，也不得覆盖上位协议、安全和 FR 约束。冲突按 GOV-002/ADR 处理。

## 2. 现行详细设计（全部 Accepted design）

| 设计 | 主要权威内容 | 验收 / 任务 |
| --- | --- | --- |
| [ED01](adapter/ED-01-SDK-AND-MODULES.md) | SDK、职责、实例、Connector/Mapper、可信 Runtime | SDK01–10 / #9 |
| [ED02](adapter/ED-02-PLATFORM-INSPECTION.md) | 授权审查、Profile、证据、无文档接入、停止与恢复 | INS01–12 / #10 |
| [ED03 / ED03A](adapter/ED-03-SEMANTICS-AND-MAPPING.md) | Descriptor、语义映射、身份关系、权威解析、扩展消费与规则能力 | MAP01–20 / #9/10/13 |
| [ED03B](adapter/ED-03B-MAPPING-ENGINE-ADR.md) | 结构化 TypeScript SDK、领域函数、隔离、预算与追溯；历史 CEL 已替代 | TECH01–08 / #9/10/11/14 |
| [ED04](adapter/ED-04-BUILDER-AND-INDEPENDENT-VALIDATION.md) | Builder、独立 oracle、报告、精确制品审批及部分能力 | GEN01–12 / #10 |
| [ED05 / ED05A](adapter/ED-05-RUNTIME-AND-SYNCHRONIZATION.md) | 调度、读单元、局部提交、游标、原子事务、撤权与恢复；基础可用优先 | RT01–16 / #9/14 |
| [ED06](adapter/ED-06-PACKAGE-AND-LIFECYCLE.md) | 不可变制品、离线依赖、信任、个人实例、升级回滚 | PKG01–14 / #11 |
| [ED07](adapter/ED-07-FEEDBACK-AND-EVOLUTION.md) | 反馈、影响分析、修订、知识纠偏与消费失效 | EVO01–14 / #12/13/14 |

ED03A/ED05A 为原文件内修订，不另建重复模块。共享消费与生命周期逻辑另见 [Business Context](BUSINESS-CONTEXT.md)、[Integration Lifecycle](INTEGRATION-LIFECYCLE.md)。已确认 TypeScript 路线、知识隔离、权限、事务及兼容行为不可由工程 Agent 任意改变；局部实现和实际依赖选择遵循统一契约 §7。

## 3. 样例、图表与验收

| 资产 | 作用 |
| --- | --- |
| [ED03 Snapshot](adapter/ED-03-example-snapshot.json) | 公开合成 rc.2 业务样例 |
| [ED07 correction fixture](adapter/ED-07-example-correction.json) | 合成知识纠偏与真实业务变化预期 |
| [动态采集 SVG](adapter/ED-05-acquisition-frequency.svg) | ED05 具体业务示意，非性能指标 |
| [专项图表索引](adapter/T02-DIAGRAM-INDEX.md) | 原 ED 图、补档 A–Q、共享双语架构源及归档限制 |
| [独立验收矩阵](adapter/T02-ACCEPTANCE-MATRIX.md) | 106 项设计用例、贯穿式复验、任务/FR 映射 |
| [最终交接审查](adapter/T02-HANDOFF-REVIEW.md) | T-DoD、确认过程、固定版本与实证失败出口 |

图表数量、验收 ID 和冻结 SHA 只由相应索引/最终审查维护，不在本入口重复登记。公开样例不是隐藏 oracle 或真实客户数据。实际渲染、完整历史视觉稿逐张复核、正式测试、独立 Agent 实测、SIM03 真实交付和宿主隔离仍未验证；以最终审查 §9 记录为准。

## 4. 工程入口

[WB-REQ-003 #8](https://github.com/LordVenatagon/dsh-worknerve/issues/8) 为需求总入口；现有 #9–14 任务及依赖见 [验收矩阵](adapter/T02-ACCEPTANCE-MATRIX.md) §1 和对应 Issue。已验收 [#4 SIM03 / CODEX-TASK-01](CODEX-TASK-01.md) 与 #9 是复用和回归依据；#10 维持独立验收、#11–14 暂缓。优先审计复用实际 SDK、codec 与 [SIM02 参考](../reference/S2-SIM02/README.md)，不重写既有基础。后续按依赖与独立实施授权逐项 Ready，理论退出不激活任务。

## 5. 历史记录及维护规则

历次准备度评估、候选设计顺序、原索引版本及阶段性评审均完整保留在 [收尾时的旧索引](https://github.com/LordVenatagon/dsh-worknerve/blob/24e0c2791d1fe524b3593e7fc67f585775689868/docs/ADAPTER-ENGINEERING-DESIGN.md) 和 [交接审查 §1–8](adapter/T02-HANDOFF-REVIEW.md)。本次仅将入口改为现行权威导航，不删除原 ED、图、样例、验收或决定历史。后续不按聊天轮次追加平行规范或重复审查摘要；真实工程证据要求重大修订时按 GOV-002 更新现有权威资产、记录 ADR/替代关系及关联任务。参见 [项目文档导航](README.md)。
