# DSH WorkNerve — 文档与理论资产导航

本页是全项目文档的统一导航（documentation map），不复制正式契约、决策、验收或任务状态。各领域权威文件与 GitHub Issue 才是事实来源；[开发治理 §8](DEVELOPMENT-GOVERNANCE.md) 规定理论退出和文档维护规则。技术规范目前以中文为主；项目介绍见 [中文 README](../README.md) / [English README](../README.en.md)。

## 1. 全局规范

**从业务变化追到 DSH 中的使用结果。** 从[需求工作台的首个使用场景](PRODUCT-ROADMAP.md#dsh-first)进入，按[项目运行规则](DEVELOPMENT-GOVERNANCE.md#function-first)选择工作。现有[宿主探针](../packages/dsh-plugin/README.md)只证明部分接入。F1–F5 已批准，历史 M1/M2 等待说明只作追溯。按 [#2 最新决定](https://github.com/LordVenatagon/dsh-worknerve/issues/2)核实授权与后置项，保留 J06/J04 义务。

**新人及工程 Agent 阅读顺序：** 产品愿景/路线 → 现行软件详细设计 → 任务涉及的 DD 和原领域契约 → J04/J05 实施与验收 → AGENTS 与实际获准 Issue。没有必要读取全部研究、历史轮次或原模拟实现。

| 需要了解 | 唯一主要入口 |
| --- | --- |
| 产品定位与长期目标 | [PRODUCT-VISION](PRODUCT-VISION.md) |
| 产品版本、范围及工程演进 | [PRODUCT-ROADMAP](PRODUCT-ROADMAP.md) |
| 总体架构基准 | [Architecture Baseline 1.0](../baseline/architecture-baseline-1.0/Architecture-Baseline-1.0.md)；现行领域修订见下表 |
| **正式软件详细设计** | [现行阅读版 / J06](architecture/software/README.md#j06)（总体架构、跨域行为、模块入口、技术决策、开放风险与 T-DoD）；[DD-01～12 直接阅读索引](architecture/software/README.md#领域与共享内核详细设计)；各卷各自为唯一正文。Accepted baseline，非工程授权。 |
| 决策、理论工作流、T-DoD、资产治理 | [DEVELOPMENT-GOVERNANCE](DEVELOPMENT-GOVERNANCE.md) |
| 第一代发布门槛 | [FIRST-RELEASE-GATES](FIRST-RELEASE-GATES.md) |
| 共享架构图（可维护原源） | [中文](architecture/README.md) / [English](architecture/README.en.md) |
| **统一前端视觉与交互设计语言（v2.0）** | [FRONTEND-DESIGN-LANGUAGE](FRONTEND-DESIGN-LANGUAGE.md)（认知心理学 6 项公理、唯一共享 Tokens、5 类标准构件与提交自检门禁，融合 Atlas 4.5.6 与 NextGen V2） |
| Atlas 产品体验及历史基线 | [现行体验替代原则](PRODUCT-ROADMAP.md#atlas-产品体验基线的替代原则accepted2026-12-09)、[P2 验收映射](FIRST-RELEASE-GATES.md)；历史只读 [Atlas 4.5.6 设计语言](../baseline/DSH-Handoff-4.5.6/01-Frontend-Design-Language.md)、[前端交接](../baseline/DSH-Handoff-4.5.6/02-Phase-2-Engineering-Handoff.md) |
| 当前协议候选及参考 | [S1 rc.2](../reference/S1-RC02-05/)、[SIM02](../reference/S2-SIM02/)；参考资产不等于生产实现 |

## 2. 理论专项

| ID | 职责与主入口 |
| --- | --- |
| T01 | [BUSINESS-SEMANTICS](BUSINESS-SEMANTICS.md)：业务语义、身份、关系、状态、权威、扩展与个人范围 |
| T02 | [ADAPTER-ENGINEERING-DESIGN](ADAPTER-ENGINEERING-DESIGN.md)：专项成果唯一导航；[ADP 总体架构](ADAPTER-ARCHITECTURE.md)；详细契约、样例、验收、图及历史均由该入口链接 |
| T03 | [PERCEPTION-ARCHITECTURE](PERCEPTION-ARCHITECTURE.md)：个人感知、事件、时序影响、注意力、Atlas/Agent 消费；PER-007 为成果索引与工程交接 |
| T04 | [BUSINESS-CONTEXT](BUSINESS-CONTEXT.md) ：授权消费边界与 T04 Agent 关联、会话及业务上下文专项入口；具体状态与设计见该文 |
| T05 | [INTEGRATION-LIFECYCLE](INTEGRATION-LIFECYCLE.md)：团队、企业资产共享、身份与授权专项入口；复用 T02 ED06、T01 权限语义 |
| T06 | [INTELLIGENT-EVOLUTION](INTELLIGENT-EVOLUTION.md)：跨认知演进的逻辑衔接，复用 ED07、PER-002、CTX 与 T05；正式退出仍按 T-DoD |

专项正式状态以 [治理 §8.5](DEVELOPMENT-GOVERNANCE.md#85-当前落地)、各专项入口及最新 T-DoD 记录为准，不在本页另维护状态表。不把既有跨专项基础重复设计或复制为未来专项。

## 3. 工程与实证（非理论规范）

| 用途 | 入口 |
| --- | --- |
| 项目治理与日常管理 | [项目如何持续运转](DEVELOPMENT-GOVERNANCE.md#项目如何持续运转) |
| Agent 协作、授权、交付 | [AGENTS.md](../AGENTS.md) |
| 现行工程授权及准备 | [GitHub Issues](https://github.com/LordVenatagon/dsh-worknerve/issues)、[J06](architecture/software/README.md#j06) / [J04/J05](architecture/software/ENGINEERING.md)；[CODEX-TASK-01](CODEX-TASK-01.md) 为 #4 已验收历史规格 |
| 迁移及复用边界 | [TRANSITION](TRANSITION.md) |
| 工程能力建设指导 | [AGENT-ENGINEERING](AGENT-ENGINEERING.md) |
| 历史原始交接 | [ENGINEERING-HANDOFF](ENGINEERING-HANDOFF.md)、[历史 archives](https://github.com/LordVenatagon/dsh-worknerve/tree/fcc13a8facabf9447ad536cff9c5aebf092cdf8b/archives)、[历史完整性清单](https://github.com/LordVenatagon/dsh-worknerve/blob/fcc13a8facabf9447ad536cff9c5aebf092cdf8b/docs/engineering-transition-1.0.SHA256SUMS.txt) |
| 测试、审计实证 | [reference](../reference/)、[历史 evidence](https://github.com/LordVenatagon/dsh-worknerve/tree/fcc13a8facabf9447ad536cff9c5aebf092cdf8b/evidence) |
| 市场/技术研究（不直接成为设计） | [research/market](research/market/README.md) |

任务状态、实施依赖、实际测试结果以相关 Issue/PR、原始证据及用户授权为准。不得从已确认理论推导自动工程授权。

## 4. 维护方式

优先更新现有权威文档，在专题主入口登记独立资产；不按对话轮次新增平行规范。共享设计在其所有者文件修订，其他专项引用；历史使用固定 Git commit 链接和 ADR，不复制一整套历史设计到新目录。具体新增、归档与收尾规则以 [GOV-002 §8.7](DEVELOPMENT-GOVERNANCE.md#87-理论资产组织与增量维护) 为准。保留原文件路径、ID、图源与冻结资产，不为目录整齐牺牲可追溯性。

## 5. 仓库资产与证据维护

贡献、安全及项目许可入口：[CONTRIBUTING](../CONTRIBUTING.md) · [SECURITY](../SECURITY.md) · [Apache-2.0 LICENSE](../LICENSE)。ADR/RFC 统一维护于 [docs/adr](adr/)，历史 ADR 不覆盖现行技术基线。

| 资产 | 路径及用途 |
| --- | --- |
| 正式源码与测试 | [packages](../packages/)、[tests](../tests/)；M1 基础工程，覆盖依赖边界、合成装配、运行资源、存储及浏览器用例 |
| 详细设计 | [architecture/software](architecture/software/)；软件唯一总体入口为 [J06](architecture/software/README.md#j06)，各卷维护具体接口与行为 |
| 领域契约与共享图 | [adapter](adapter/)、[architecture](architecture/) 及第 2 节各专项 |
| 历史验证 | [verification/legacy](../verification/legacy/)、[reference](../reference/)、[历史 evidence](https://github.com/LordVenatagon/dsh-worknerve/tree/fcc13a8facabf9447ad536cff9c5aebf092cdf8b/evidence)；不进入正式产品默认构建 |
| 冻结基准与归档 | [baseline](../baseline/)、[reports](reports/)；[历史 archives](https://github.com/LordVenatagon/dsh-worknerve/tree/fcc13a8facabf9447ad536cff9c5aebf092cdf8b/archives) 仅从固定版本访问，保留原始字节、验收及复现边界 |
| 研究与决策依据 | [软件研究](research/SOFTWARE-RESEARCH.md)、[市场研究](research/market/README.md)、[ADR](adr/)；研究不能替代现行契约 |
| 研发辅助 | [scripts](../scripts/)、[Windows 基础工程 CI](../.github/workflows/foundation.yml)、[锁文件](../pnpm-lock.yaml) |

**当前工程入口。** main 已建立四个私有 workspace 包、六域四内核与前后端独立源码入口。合并提交 `1630f19` 的 Windows CI 使用 Node 26.15.0 与 pnpm 12.27.0，通过冻结锁安装、Syncpack 依赖检查、类型检查、Nx 构建和测试。干净工作区须先构建，再运行测试。详见[根 README](../README.md)、[固定 CI 运行证据](https://github.com/LordVenatagon/dsh-worknerve/actions/runs/48739473228)。

**宿主证据与范围。** #50 记录了独立浏览器合成 A/B 验证，以及真实 DSH Web 加载工作台前后端、认证读取合成数据和卸载的验证。Electron 专项经维护者批准后置，未运行。[M1 阶段验收](https://github.com/LordVenatagon/dsh-worknerve/issues/50#issuecomment-7692754908) 未扩大宿主验证范围。平台 SDK／执行器、企业及生产验收继续沿各自门禁。详见 [#50 报告](reports/WN-M01-FOUNDATION-COVERAGE.md) 与 [DSH 包入口](../packages/dsh-plugin/README.md)。

**历史复现。** 旧 SIM03/04 原环境通过[固定 checkout](https://github.com/LordVenatagon/dsh-worknerve/tree/e8a00f1a1974cf487de151bd20bf9b2c45d79023)复现。有限结构 smoke 4/4 保留于[主线结构迁移记录](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/README.md#5-仓库资产与证据维护)。#10/PR21 独立。

**历史分支与重复资产治理（Final Readiness，2026-12-09）。** 对初始 `c73547aceadbed59e019b9c476e2af447e558a54` 的 11 个非 main 分支逐项 compare，以下九个 ahead 0；本轮对 `396d1a750f79b0deba961c080fe9da138710de68` 回读全部分支头一致。当前唯一工作流 Pages 仅监听 main；正式接手与历史 SIM03/04 复现使用固定 commit，旧报告分支名是历史定位，旧 SIM03 workflow 仅在历史 checkout。检查 18 个主要导航、工程、报告、辅助脚本及 workflow 文本，未发现要求这些旧 ref 继续存在的现行执行入口。删除时仍以实际最新 SHA/权限、未合并 PR 与当前工作区复核为准；本轮连接无删除 ref 权限接口，未删除。

| 归档分支候选 | 固定 HEAD（删除前须与实际一致） |
| --- | --- |
| `codex/pages-atlas-4.5.6` | [77fa6f4](https://github.com/LordVenatagon/dsh-worknerve/commit/77fa6f4549994160591cc6b8a8e35e0b24f4314c) |
| `codex/sim04` | [19d9db5](https://github.com/LordVenatagon/dsh-worknerve/commit/19d9db5bccbda4b47815f065ba8f08fe31f66890) |
| `codex/worknerve-brand-migration` | [0dafedc](https://github.com/LordVenatagon/dsh-worknerve/commit/0dafedcd75e4fc72fad991d16d0ff7419c249816) |
| `codex/worknerve-pages` | [7169496](https://github.com/LordVenatagon/dsh-worknerve/commit/716949653ce6bdd1fc3130a30c8a2353ed40abbe) |
| `engineering/repository-structure` | [e8a7912](https://github.com/LordVenatagon/dsh-worknerve/commit/e8a7912b7d6c3b45e261be5c112b07e40ad69eb5) |
| `engineering/sim03-http` | [40ea9e1](https://github.com/LordVenatagon/dsh-worknerve/commit/40ea9e10671f8540eb92eec36f5c989b6b56e089) |
| `fix/pages-full-motion-demo` | [7326726](https://github.com/LordVenatagon/dsh-worknerve/commit/732672619dce87cba6becab8b13e96861459a96c) |
| `governance/self-hosting-bootstrap` | [89a0f0c](https://github.com/LordVenatagon/dsh-worknerve/commit/89a0f0cf8f43552f948808bbc4da02b9857dc150) |
| `import/engineering-transition-1.0` | [4791e4b](https://github.com/LordVenatagon/dsh-worknerve/commit/4791e4b9f9fb41379c9c772144ef841d9395079c) |

保护 main、`codex/sim05`（6 个独有提交，PR21/#10）和 `governance/multi-contributor-foundation`（16 个独有提交，PR27），不删除、不重置、不合并。历史复现通过固定 SHA，不依赖保留分支。

**历史证据（清理前归档保留判定）。** 八个 ZIP（5,118,824 bytes）逐一读取中央目录，共 173 条目录项，并与最初导入 `4791e4b9f9fb41379c9c772144ef841d9395079c` 的 Git blob SHA 比对，8/8 一致。P2.0 与早期 S1 RC01/S2 SIM01 等包含独立历史资产；P2.1 ZIP 与展开的 reference 存在版本差异（如 README/verify_r01 大小）。根 evidence/p21.tap、s1.txt、sim02.txt 与 reference 各自对应报告 3/3 字节标识与文本均不同（LF 规范化后仍不同），不能当作重复副本删除。先前发现的 16 组相同 blob 属于自包含验证副本、原件或对照图片。保留原始归档、独立复现及验证身份，不接入主线默认构建。中央目录可读且 Git 对象原样，不等于已逐条解压、CRC/清单验签或重跑历史测试；实际复现仍按各固定版本。三个仅 README 的 Adapter 目录具有明确准入职责，不是空包，不创建竞争 SDK。仓库管理设置及私密报告尚未变更，当时 Apache-2.0 方向已确认，历史资产权属核查未完成；现行项目级 LICENSE 及剩余权属边界以 CONTRIBUTING 为准。

**清理前复核（2026-12-10，基准 `0a3b0c87f533c2207da062f7e09ac0cae1141f5f`）。** 九个候选 ref 的 HEAD 与上表一致，逐项 compare 均为 behind / ahead=0；原 SIM03/04 固定 checkout `e8a00f1a1974cf487de151bd20bf9b2c45d79023` 同样为 main 祖先，根 manifest、lock、TS 配置及原 workflow 均存在。八个 ZIP 与原导入 Git blob 再次 8/8 一致；保留原件、独立 oracle、证据及当前 Pages 依赖，不再为形式清理删除有效资产。远程 ref 删除仍未执行，须仓库管理员以表中 SHA、实际 PR/分支状态复核后删除，不 force-push 或重写历史。目标仅保留 main 与 PR21/27 的在途分支。

**现行清理决定（2026-12-10，用户明确允许清理不再需要的历史资产）。** 将八个旧 ZIP、三份根 evidence 日志及旧交接 SHA256 清单共 12 个文件移出 main 工作树；原始字节、独立历史版本与验证证据保留于 [清理前固定提交](https://github.com/LordVenatagon/dsh-worknerve/tree/fcc13a8facabf9447ad536cff9c5aebf092cdf8b)（main 祖先，不重写 Git 历史）。历史独立性不等于必须存在于现行工作树。现行引用已转向固定版本；保留 canonical rc.2、Atlas/P2 与 Pages 输入、领域契约、reference、独立 oracle、SIM03/04 按需参考及原复现 checkout。此操作仅清理现行树，不等同于消除公开历史分发或完成权属核查，不新增工程授权。

**GitHub 交付门禁。** 仓库可见性、访问与许可见 [CONTRIBUTING](../CONTRIBUTING.md)。main 的实际规则和适用实证见 [仓库运营说明 §7](SELF-HOSTING.md#7-github-delivery-gates--交付门禁)，人工批准与独立证据的适用条件见 [GOV-001 §7.1](DEVELOPMENT-GOVERNANCE.md#71-github-最小充分门禁g01g30)。

**完整性。** 历史校验清单按各自固定版本和字节验证，不把旧清单当当前全仓校验。原根清单已移除，见 [69a699ee](https://github.com/LordVenatagon/dsh-worknerve/blob/69a699ee4058cad4dc7f06c4e9936e6ea65de06c/SHA256SUMS.txt)；原始交接清单见 [4791e4b](https://github.com/LordVenatagon/dsh-worknerve/blob/4791e4b9f9fb41379c9c772144ef841d9395079c/docs/engineering-transition-1.0.SHA256SUMS.txt)。冻结 Atlas、S1、SIM02 各自独立，唯一 canonical Schema 仍为 S1 rc.2。实际发布时生成并验证新发布清单。

## 6. 历史与研究

完整设计讨论、之前的审计、旧图和工程整理证据按 Git 固定版本追溯，不在现行导航累积过程日志。整理前完整仓库见 [806401e](https://github.com/LordVenatagon/dsh-worknerve/tree/806401e6f3f2e77822ce752bfed970e695c59962)；[原导航与核验记录](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/README.md)、[原 J06 全部审计与讨论](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/research/SOFTWARE-ARCHITECTURE.md#j06) 保留。各现行设计卷均链接自己的完整原文；不得以简化阅读版代替原独立预期或降低验收。当前尚无完整独立接手与 Mermaid 实际渲染证据，F1–F5 已于 2026-12-10 独立批准，剩余 T-DoD 和 M1 未因文档整理关闭。

**维护规则：** 现行正文只描述有效目标、约束、详细行为、接口、失败恢复、验收及明确未决事项；历史候选、来源研究与过程记录进入固定 Git 版本或现有研究/报告区。不得为每轮增建平行规范；新增或修改设计须直接维护实际 owner 并保留原 ID，遵 [GOV-002 §8.7](DEVELOPMENT-GOVERNANCE.md#87-理论资产组织与增量维护)。
