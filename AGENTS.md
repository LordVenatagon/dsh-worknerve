# DSH WorkNerve — Agent 协作与工程开发约束

## 1. 项目管理与接手

**按用户实际使用的结果交付。** 从[一次需求改期](docs/PRODUCT-ROADMAP.md#dsh-first)核实来源、处理、持久化、授权、感知和 DSH 消费。按依赖做，必要时先做后端。外部来源可合成，内部替身只证明局部。同一场景沿正式链路跑通，还要按原设计完成用户操作。工作台查 [DD-09](docs/architecture/software/WORKBENCH.md#dd-09) 和 Atlas 原件，首次可操作就实看、实用。

**当前交付方式。** 按 [GOV-001 的维护者决定](docs/DEVELOPMENT-GOVERNANCE.md#dsh-delivery)，只有 DSH 负责持续推进。按[产品交付顺序](docs/DEVELOPMENT-GOVERNANCE.md#function-first)组织实施、恢复和验证。持续授权内做完就接下一项，不等定时唤醒，不按每轮任务数收工。Codex 三项定时任务暂停，按需交互不得抢占在途工作。

- 从 [GitHub 原事项](https://github.com/LordVenatagon/dsh-worknerve/issues)及最新维护者决定核实范围、停止记录、负责人、依赖和实际分支 SHA。产品父事项为 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。历史状态、路线、标签和候选不授权开工。治理反证沿用 #52，Symphony 与 #33 调度保持暂停。
- 新接手、认领及写入前按[交接规则](docs/SELF-HOSTING.md#review-signals)完整核查。一次连续实施共用一次有效的 `pnpm project:review` 结果，按变化补查。保护未提交工作，硬停止和人工等待跨会话有效。
- 从[导航](docs/README.md)按任务取原文。功能查 [J06 批准范围](docs/architecture/software/README.md#j06)、对应 DD、[J04/J05](docs/architecture/software/ENGINEERING.md) 和原用例。维护查受影响行为，研究查待决定问题。阶段拆分与退出对整个阶段逐项核对，不能凭任务摘要删减已承诺行为。

## 2. 人与 Agent 的工作边界

**[保留承诺，改进方案](docs/DEVELOPMENT-GOVERNANCE.md#design-intent)。** 方案妨碍目标时在授权内改进，用同一场景验证收益与回退。发生越权、数据损坏或回退先隔离并修复。试用推翻结论时沿原事项修复，保留有效成果。非阻断建议不触发返工、复审或自动建单。

**维护者实时交互优先级豁免。** 文中“持续授权内做完就接下一项”“已知下一步就直接执行”“未确认前保留现行契约”**仅适用于已定案事项的无人值守连续交付**；在**与维护者实时交互推演产品/架构或研发期重构**时，以**意图对齐、第一性原理证伪（客观评估并指出伪概念，不顺从迎合冗余设计）及干净减法重构（立即叫停偏航子任务，从底层类型、持久化、路由与状态中彻底拔除本轮或前序未定案的错误过渡结构，不留半截脏代码）**为最高优先，严禁借“连续推进/保留契约”抢跑编码、擅起 Swarm 或仅做 UI 表皮文案修补。

### 必须交回讨论或取得用户明确授权

- 改变产品定位、第一代发布门槛、长期路线、当前任务的目标或范围。
- 修改已冻结的 Atlas 原件或跳过同事试用前的 P2 体验等价验收；提前建设完整 L2–L4 UI 等未获授权的后续能力（系统级 Adapter、事件驱动自动会话与企业授权下的两层可控写操作已于 2026-12-31 纳入推进，见 [ADR-0005](docs/adr/0005-enterprise-adapter-foundation-and-workshop.md)、[ADR-0006](docs/adr/0006-system-level-adapter.md)；研发期解绑旧 R-101 回退与像素比对，见 [ADR-0008](docs/adr/0008-worknerve-rebaseline-architecture-and-closure.md)）。
- 改变协议核心语义、身份或权威模型、兼容承诺、权限与安全边界；涉及架构原则的 ADR 必须先评审，不得通过实现静默生效。局部兼容实现决策可自行记录。
- 访问真实企业平台、使用真实凭据或私有样本、将企业数据传给外部服务、公开发布、执行真实业务写入。
- 未授权的外部推送、合并、发布、部署、破坏性迁移或删除历史资产。

如果任务文档与基准冲突、工程发现反例或合理疑虑，按 [GOV-001 §4.1](docs/DEVELOPMENT-GOVERNANCE.md#41-工程反向反馈与分级设计变更gov-001) 登记、分级并处置。L0/L1 在已授权范围内自主设计、修复及同步必要文档；L2 联合评审，重大变更仍需用户确认；L3 结构复审及用户批准。可以在已授权的隔离范围验证替代方案、提出权威设计 PR，不必先获原作者许可。重大冲突标记 decision-required，只停受影响路径；已知危险旧路径 fail closed，独立安全工作继续。不得以候选替代现行契约，不新增实施或合并权限。

## 3. GitHub 协作与交接

- 按[执行协议](docs/AGENT-ENGINEERING.md#delivery-loop)交付完整能力。同一使用结果的实现、异常恢复、测试及返工共用原事项、专属实施会话、工作区、分支和 PR。满足判据就转向已知的下一项获准缺口。明确要求收口时完成在途交接即停。无人值守启动、阶段分支合流另核授权。
- 写入、恢复、推送及合流前复核授权修订、停止状态、有效 owner/attempt、实际基准、共享写入范围及依赖。共用契约和根配置交指定整合人协调。仍采用单一可信协调入口和单实施写入节点；失联接手须先证明旧写入停止或已隔离。多人并发条件见 [§8.2.4](docs/AGENT-ENGINEERING.md#824-多人多-agent-并发协作协议)。
- 按可信 main 的 [DEV-MAIN-1](docs/DEVELOPMENT-GOVERNANCE.md#dev-main) 核实委托。适用时主动推送、开 PR、按实际影响审查、检查 CI、受保护合并及主线复验。无法推送则保留本地提交并说明。禁止强推覆盖、绕过门禁或由实施者自签验收。
- 按可信 main 的 [PR 审查范围](docs/DEVELOPMENT-GOVERNANCE.md#pr-review)执行。纯说明和低风险局部修复自检、必要回归、PR 与 CI 即可，免独立 Agent。新功能、跨模块、高风险、约定或验收变更、影响不明及原要求指定时必须独立审查。以 GitHub 当前 base/head 为准，变化后按影响重验。正式验收不因免审而省略。
- 已知下一步就直接执行。派单只给目标、依据、范围及必要约束。实施者验证改动，CI 跑标准回归，独立审查者从原目标实跑关键反例。等待用完成事件或有界监听。阶段、产品验收和发布由维护者决定。
- [PR](.github/pull_request_template.md) 用 `Refs #N`，写明可用结果、复跑和限制。产品交付说明来源、正式路径和 DSH 复验。原事项链接 PR，按[活动记录](docs/SELF-HOSTING.md#activity-comment-format)只补变化和缺失字段。敏感信息不公开。仅原验收要求、长期复用研究或无法用 PR/Issue 时另存必要证据。

## 3.1 双轨研发与重要决策归档

- 用户明确确认的重要决策必须在当前交接中归档至仓库权威规范及必要 ADR/RFC，不等待再次要求；记录状态、理由、影响、证据和替代关系。未确认候选不得作为正式实施依据，写入失败须明确报告。
- [GOV-001/002/003](docs/DEVELOPMENT-GOVERNANCE.md) 管理阶段授权、理论交接和结构复审。重大能力或架构变更先从目标比较方案。理论专项按 TD-01–08 验证，仅重开受影响部分。方向确认不等于理论完成或工程授权。沿用权威所有者文件，ADR/RFC 放在 `docs/adr/`。

## 3.2 Agent 工程能力治理

- 以 [Agent Engineering Guide](docs/AGENT-ENGINEERING.md) 作为能力建设、Skills/Plugins/MCP、Hooks 和工程工作流的长期指导；普通任务按需查阅，不要求逐次执行完整审计。
- 优先复用当前实际可用的模型与宿主原生能力；仅在明确缺口或可验证收益时扩展。第三方扩展须免费、开源、源码可审计，优先项目级隔离；不得擅自更改全局配置、扩大权限或向外部传输项目数据。

### 3.3 下一代 WorkNerve 产品体验原则（维护者确认，2026-12-16）

- 工作台派单、设计、实施与审查须遵守[完整体验原则及审查要求](docs/PRODUCT-ROADMAP.md#nextgen-product-principles)。交代业务能力、工程边界与代表路径，不指定审美。新接手设计、实施、审查均须读原设计并实际操作 Atlas 4.5.6 原件。
- 直接在正式 NextGen 和真实 DSH 上验证共享日历、生命周期与交付信息、指针锚定、连续深入、真实关系、精确返回和原位更新。保留授权、持久化、SSE、可访问性与性能（研发期解绑旧 R-101 回退与像素比对，第一次给真实企业同事用之前补齐原 P2 体验等价验收，见 [ADR-0008](docs/adr/0008-worknerve-rebaseline-architecture-and-closure.md)）。实施者实操自检并报告残余。独立审查实操对照原件、有效探索成果与当前实现，用连续手势录屏、帧、延迟、位置和业务结果判退化。新候选未达门槛不得按旧目标合入。

### 工作台迭代（2026-12-22）

- 先用用户实际操作复现，明确预期和现状。旧测试与新反馈冲突时同时展示两种结果，未确认前保留现行契约。发现一次错点、遮挡或返回异常，沿共用机制集中检查同类场景，修复后保留能暴露原缺陷的反例。不要按单个坐标逐个交付。
- 试改按需选[本地快速验证](scripts/map-feedback.md)。同一基准复用定位、合成输入和已有证据，只复跑受影响路径。不要为每次试改重做全仓构建、README 截图、提交、部署、线上比对或无变化轮询。候选稳定后一次完成受影响的说明、正式操作验证、独立审查与 CI。公开展示页不能替代安装版 DSH。
- 复用当前任务的简短交接，说明用户可见差距、复现入口、已排除原因和待判问题。不按并发上限派单，不让多个上下文重复调查同一问题。先看失败位置，原始长输出就地保存。无新增结论不追加过程报告。不要用耗时、Token 或检查数代替用户结果。

## 4. 已确认的工程约束

贡献及安全报告见 [CONTRIBUTING](CONTRIBUTING.md) 与 [SECURITY](SECURITY.md)；项目级 [Apache-2.0](LICENSE) 已生效，限项目有权许可的资产；第三方及未核实历史资产不得推定再许可，具体边界以 CONTRIBUTING 为准。ADR/RFC 统一使用 `docs/adr/`。

- 遵循[产品路线](docs/PRODUCT-ROADMAP.md)、未被替代的 Architecture Baseline 1.0 和 [FR/P2](docs/FIRST-RELEASE-GATES.md)。Atlas 4.5.6 原件只读，继承观察骨架和有效能力，目标是超越原型。中英文 README 同步维护。
- 协议 rc.2 尚未正式冻结；变更须记录 ADR、兼容性及回归。保留原始语义、事实证据、稳定身份、未知状态、正式时间线；本地辅助不得篡改底层企业权威事实（看板展示进度可按 A4 往前推并标「门户尚未更新」，但绝不推成「已完成」）。模型不得逐次参与确定性后台同步。
- 企业适配工程独立；公共 Adapter 组合扩展；凭据、企业私有样本、内部地址不进入公共仓库或外部模型。正式语义变更须人工核实，用户和系统均可反馈；不得伪造批准。
- Adapter 和 Business Context 独立于 UI。Agent 显式绑定任意业务层级，授权最小上下文；Agent 完成不是需求完成。所有访问边界应 fail closed；撤权不能等待普通同步恢复。写操作权限以企业授权为准，通过「红线工具前确定性拦截 + 灰区模型判断/一句话问人 + 钩子统一留痕」两层控制，Agent 严禁自我提权；事件驱动自动会话遵守企业/系统红线与个人偏好分层（见 [ADR-0006](docs/adr/0006-system-level-adapter.md)、[ADR-0007](docs/adr/0007-worknerve-formal-kernel.md)）。
- 当前产品接入默认仅在模拟环境验证。唯一特例按 [#5 本次维护者授权](https://github.com/LordVenatagon/dsh-worknerve/issues/5#issuecomment-7881530188)，仅可用本机已有 gh 登录只读本仓库以及 Project #1 里本仓库事项已授权的日期和状态。私有值限本机隔离工作区，不进入仓库、日志、聊天、普通 CI 或外部模型。不得尝试企业内网、扫描外部平台或虚构宿主 API。正式宿主与企业接入待本地验证。
- 优先免费开源可审计依赖，兼顾 Windows、pnpm、内网 npm。现行方向为 TypeScript-first、Node26 LTS 首选、Node24 实证兼容备选、SQLite/node:sqlite、pnpm workspace + catalog 与 M1 轻量 Nx；Python 保留为独立参考验证。具体版本、Effect 等候选与依赖准入遵 [STRUCTURE §12](docs/architecture/software/STRUCTURE.md) 和 H1–5 实证，不从技术方向推导阶段授权；获准任务内符合技术基线的项目级依赖安装无需逐包申请。依据实际仓库和依赖能力写 ADR。
- 产品源码在 `packages/`，正式测试在 `tests/`。源资产只读，`reference/` 和 `verification/legacy/sim03-04/` 仅作参考，旧验证排除于根 workspace、typecheck 和 test，禁止生成竞争 SDK。#10/PR #21 与 #33 封存，不得直接合并 #21，保留原独立验证、P02 和 T-DoD 义务。历史证据按[导航](docs/README.md)查固定版本，不混入主线。
