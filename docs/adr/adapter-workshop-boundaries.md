# ADR · 平台插件、Adapter Workshop 与企业制品的复用边界

**Proposed · 2026-12-21 · 仅供架构评审**  
基准 [405ee841](https://github.com/LordVenatagon/dsh-worknerve/commit/405ee84114895763e8535a9036c41b9f530c1059) · 关联 #2，历史依据 #5、#10、#11。T02 / DD05 与 DD08 共同评审，DSH 宿主、授权及数据所有者会签相关边界。适用 Connected Perception 接入路径。独立记录跨域装配选择，详细契约仍归 [T02](../ADAPTER-ENGINEERING-DESIGN.md) 和 [J06](../architecture/software/README.md)。不替代已确认设计，不重开整个 T02，不授权实施、发布、外网传样或真实系统接入。

## 1. 先核对事实

| 基准资料 | 有效约束与证据限度 |
|---|---|
| [AGENTS](../../AGENTS.md) 与 [GOV](../DEVELOPMENT-GOVERNANCE.md) | 协议 rc.2 未冻结。架构原则先评审。企业工程独立，模型不参与逐次同步。依 §4.1、§8.7 局部处理新增问题。 |
| [路线](../PRODUCT-ROADMAP.md) | 允许部分能力，第一代不要求主动理解任意平台。指定未知模拟源仍须独立验证。系统级 Adapter 面向后续任务工作台中的长期系统资产和执行上下文，不能用它命名平台 Connector 或继承授权。 |
| [DD09 §6.3](../architecture/software/WORKBENCH.md) | 先查目录。已有资产走查验、安装、身份、配置、启用、基线。未知源才走 ED02 → ED04 → 审批。presentation 不导入企业 SDK。 |
| [结构](../architecture/software/STRUCTURE.md)、[DD05](../architecture/software/BUSINESS-DOMAINS.md)、[DD08](../architecture/software/INTEGRATION-EVOLUTION.md) | 采集和提交协调归 Adapter Runtime，实例与信任归 Integration，纠偏归 Evolution。授权和事务各有唯一所有者。 |
| [工程](../architecture/software/ENGINEERING.md) 与 [研究](../research/SOFTWARE-RESEARCH.md) | J04/J05 目标包受 exact ABI、H4 等约束。研究中的宿主、SDK 和隔离比较是选型依据。DSH-native 方向已确认，具体浏览器桥仍须实证。 |
| [DSH 操作说明](../../packages/dsh-plugin/README.md#workshop) 与 [#148](https://github.com/LordVenatagon/dsh-worknerve/pull/148)、[#162](https://github.com/LordVenatagon/dsh-worknerve/pull/162) | 已知合成部署可补证、选择、冻结、留出验证和双文件交接。Cedar 两成员独立安装授权，升级新增日历仍须另授。不能外推为通用未知系统生成。 |
| [#165](https://github.com/LordVenatagon/dsh-worknerve/pull/165) 和 [实现说明](../reports/WN-ADAPTER-RUNTIME-SEAM.md) | 内部注册接口只允许 github-cli 与 ical-library，实际传输在原 reader。未交付通用加载器、正式 SDK 或不可信隔离。 |
| [#130](https://github.com/LordVenatagon/dsh-worknerve/pull/130) 与 [#168](https://github.com/LordVenatagon/dsh-worknerve/pull/168) | 日历整窗更新与排期续读不同。当前 main 已保护待核、隔离和未应用改期进入任务 Context 的路径，迁移必须保留。 |

### 源码定位

下列相对路径以 [worknerve/src](../../packages/worknerve/src/) 为根。只读静态核对，PR 中的实跑记录不计为本轮结果。

- [registry](../../packages/worknerve/src/domains/adapter/registry.ts) 的类型、策略、操作表和 resolve 都有具体来源分支。bind 复用 [read-unit-key](../../packages/worknerve/src/domains/adapter/read-unit-key.ts)。[read-unit](../../packages/worknerve/src/domains/adapter/read-unit.ts) 还按需求和部署的能力与游标版本校验。仅改注册表不能支持新输入。保留可信校验，平台解析与业务校验分属两侧。
- composition/release-workshop、release-engineering 和 domains/integration/release-review 处理合成排期。domains/adapter/release-mapping 和 domains/integration/cedar 含特定规则。composition/personal-adapter、schedule-source 与 infrastructure/adapter-installation 承接实例和同步。[日历入口](../../packages/dsh-plugin/src/backend/icalendar.ts) 仍使用宿主订阅与解析器。
- kernels/authorization 的 RequirementAccess、domains/context 的 task-context、domains/perception 的 risk-episode、domains/evolution 的 schedule-review 分别提供访问、任务投影、风险和修订路径。runtime/index 管理资源和代次。composition/index、nextgen 负责装配。现有局部实现不足以证明任意插件均贯穿这些路径。
- 锁文件中当前 workspace 子包为 contracts、worknerve、presentation、dsh-plugin。目标物理包不得据此视为已经启用。

## 2. 变更判断与选择

| 提议 | 判断 | 兼容路径 |
|---|---|---|
| 公共层保留抽象，平台协议可缺席 | 与 [C01–08](../adapter/T02-INTEGRATION-CONTRACT.md) 相容，现行注册实现需要调整 | 从受信装配注入精确策略和允许操作，保留旧入口及拒绝语义。零平台也能启动。 |
| 强制每个企业制品依赖公共平台包 | 与企业可直接使用唯一 SDK 冲突 | 有现成插件优先组合。无插件时可由独立企业工程实现私有 Connector，同样受审。无受信实现时只能交接 Profile。 |
| 独立工作坊插件包 | 职责兼容，独立安装、生命周期和浏览器信任边界属于架构选择 | 先独立入口和依赖方向，再证明可卸载和宿主能力后物理分包。现有 DSH 会话作入口。 |
| 登录即自动遍历全部可读能力 | 超出 ED02 指定目标和操作许可，单个账号也无法证明全集 | 扩展到多条获准路径和有证据的只读操作。以范围清单报告缺口，禁止猜测接口、枚举隐藏资源或试写。 |
| 确认后生成企业基板 | 与 ED04/06 相容，若个人确认直接发布则冲突 | 个人确认生成私有候选工程，独立验证、精确审批后才能分发。 |
| 平台提供权限、提醒和恢复逻辑 | 权限裁决、个人感知和事务归属不可下移 | 插件解释来源信号，企业定义适用规则及建议，可信内核裁决，Perception 执行获准策略。 |

不选把协议继续累积到注册表，因每增加来源都要修改核心。也不选运行时任意导入 npm 包，因发现不等于信任。推荐先做受信静态注册和离线目录解析。独立可分发插件、动态执行和浏览器能力分别验证，避免将三个问题捆绑。

## 3. 运行与制作关系

```mermaid
flowchart TD
  H["DSH 维护入口"] --> W["可选 Workshop · ED02/04"]
  W --> B["私有企业工程与候选"]
  B --> V["独立验证与维护者批准"]
  V --> I["Integration · ED06 目录和实例"]
  P["可选平台插件"] --> I
  I --> R["可信 Adapter Runtime · ED05"]
  K["公共契约 · ED01 与 C08"] -.约束.-> P
  K -.约束.-> B
  K -.约束.-> R
  R --> G["受控只读端口与凭据代理"]
  G --> S["获准来源"]
  S --> G
  G --> R
  R --> D["WorkNerve 授权校验与原子提交"]
  D --> C["授权 Business Context"]
  C --> A["DSH UI 与绑定 Agent"]
  C --> T["Perception"]
  A --> E["ED07 反馈与隔离"]
  E --> W
```

图示运行协作。平台插件与企业代码仅依赖唯一 SDK 公共面。运行时依赖注入的端口，不反向导入工作坊。DSH 维护入口只持有该角色获准的审查投影，原始观察不会进入业务会话。

| 所有者 | 输入 → 输出 | 禁止依赖或越权 |
|---|---|---|
| 公共契约及可信注册器 | 已批准 descriptor、操作集合 → 不可变 binding 或 unsupported | 无平台名分支、平台 API、URL 解释、凭据、UI 和事实写入。契约不自带执行权。 |
| 平台插件 | 绑定、获准 ReadPort、分页状态 → 原生观察、字段类型、权限信号、错误及覆盖 | 不直接联网、取秘密、造授权、持有数据库或确定企业业务含义。 |
| Workshop | 目标、许可、观察、人工答案 → 私有 Profile、候选工程、待核项 | 不批准自己，不读隐藏答案，不作为同步依赖。 |
| 企业基板 | 固定组件、企业定义和证据 → 版本化规则、配置 schema、测试和候选制品 | 不修改 core，不导入 Workbench，不替代授权、感知与业务真源。 |
| Integration 与独立验证器 | 精确候选 → 独立报告；审批和信任 → 个人实例 | 构建者不能签发通过。安装不给业务授权。 |
| Runtime 与可信代理 | 实例、身份、epoch、预算、游标 → 观察校验、提交提案、回执、健康 | 禁止模型、浏览器探索、自由 URL、任意脚本和持久化个人秘密。 |
| 业务内核 | 提案及授权依据 → 来源事实与证据、授权投影、感知及反馈 | 业务提交单一事务所有者。禁止插件直写、UI 读原始表、Agent 旁路取数。 |

### 平台知识组装与读取实现选择

2026-12-21 维护者认可总体方向，提出由 Workshop 将平台知识组装到企业 Adapter。登录抽象、读取方式与下面的装配细节为评审候选，未冻结 SDK。沿 ED01 ReadPort、ED02 Profile、ED06 依赖锁和实例绑定实现，不新增通用命令接口。

**制作时。** 工作坊从审查过的组件中选择平台原生对象、字段、操作、分页、错误和权限信号的定义，连同适用版本及企业规则固化到私有工程。纯定义可随包分发，已审代码按 ED06 内含或精确引用，外部工具只锁定允许的版本、来源与调用契约。安装时解析依赖，缺少实现则暂停相关能力。按企业维护差异，升级公共组件时对比差异并重新验证。公共组件不吸收企业定义。个人账号、登录状态与本机工具路径留在实例侧。

**登录。** SDK 只表达认证方式、所需交互和状态。接入实现声明支持的方式，受信宿主处理本人授权，核实来源、租户和稳定账号标识；插件只看到可用性。支持已有工具身份、浏览器授权或设备授权、受控凭据槽、仅交互的浏览器会话及明确允许的匿名读取。SSO 和二次验证是交互中的步骤，企业 CA 是连接策略。登录可用、允许读取某个范围、可在后台续期分别判定。会话过期暂停；切换账号后旧绑定失效，重新核验并独立建立基线。不能保证进程执行期间身份稳定时，拒绝后台同步。

**读取。** 每个能力的 operationKey 在构建时选定一个获准实现。CLI、MCP、平台库或直接 API 都经宿主受控端口执行。优先选满足当前需要且维护成本最低的现成实现。Workshop 可用 MCP 辅助理解结构，Runtime 可直接按固定工具契约调用，不需要模型参与。禁止将原始 MCP 服务暴露给业务 Agent。工具提供的只读提示不构成许可。CLI 必须固定可执行文件与参数模板，隔离配置和环境，禁用自由命令和交互提示。MCP 固定受信服务、工具、输入输出契约和个人身份。禁止将企业数据发往未获准的远程服务。

| 需求 | 可复用条件 | 不满足时 |
|---|---|---|
| 查询一条记录 | 账号可核实、结构稳定、原生身份和来源可定位 | 仅作审查线索 |
| 读取列表 | 另需范围、分页终止、截断和拒绝可判断 | 只报告已验证部分，不据此删除 |
| 增量同步 | 另需可靠修订或游标、重放去重、失效恢复 | 采用获准整窗或仅补该能力的 API |
| 切换底层实现 | 对照同一模拟账号、数据与拒绝结果，证明身份、范围、字段和水位兼容 | 阻止静默切换，重新授权或重建基线 |

例如 GitLab 议题列表可先用 [glab](https://docs.gitlab.com/cli/issue/list/) 的 JSON 分页。若只缺状态历史，单独为历史定义获准读取，不重写列表。Confluence 可评估 [mcp-atlassian](https://github.com/sooperset/mcp-atlassian)，需核企业可用认证。[Mattermost 官方 MCP](https://docs.mattermost.com/agents/docs/mcp_server) 依赖服务端版本、许可与管理员配置，不能作为个人接入前提。参考 [MCP ToolAnnotations](https://modelcontextprotocol.io/specification/2025-11-25/schema#toolannotations)。以上仅为文档对照，未准入新依赖。

### 工作坊怎样自动判断复用范围（候选）

以“本项目的议题有没有改期、期间是否关闭过”为例。先把用户需要的结果拆成可单独证明的断言，分别要求当前日期、上次和本次日期差异、来源报告的改期历史、开关状态事件。当前值不证明过程。能力清单来自获准目录、明确导入的文档、工具定义与已批准样本。只分析已有材料，不自动安装、执行或联网发现未知工具。

1. 把目标与已有 ED01 capabilityKey、ED02 operations 和 ED04 依赖对应。每项记录所需字段、稳定身份、范围、时效、历史、覆盖和失败语义。模型提出选项，人工确认企业字段是否真代表业务目标。
2. 按目标核对个人身份、作用域、只读依据、证据可追溯性和可预测结构。缺项只留线索，显式禁止直接排除。缺少完整分页或一致性依据，只考虑获准的单条查询。缺增量恢复证据时，独立验证整窗模式。历史证据与同步方式分开判断，不能用高频轮询补出未观察事件。
3. 候选结果写入既有 Profile 的 capabilities、claims、questions 和 coverageLimitations。每项显示可复用部分、缺口、下一项最小验证、阻断的下游，以及实现版本和证据引用。复用、组合、补实现、暂不支持是界面建议，不扩充协议状态。仅有文档保持 candidate 或 unknown，验证与审批走 ED04/06。
4. 多个组合都满足硬条件时，先看额外授权与部署依赖，再比较每轮请求量、失败恢复及维护成本。存在一个合格实现就不默认同时部署三套。替换时重新验身份、字段和范围等价性。

| 目标 | 文档能确定什么 | 工作坊建议及验证缺口 |
|---|---|---|
| 已知议题当前日期 | [GitLab MCP](https://docs.gitlab.com/user/model_context_protocol/mcp_server_tools_work_items/) 的 list_work_items 只返回摘要，get_work_item 才含日期。19.7 详情结构亦有变化 | 仅需单条时直接评估详情。若有 100 条都需详情且无批量读取或缓存，除列表外还需 100 次详情调用。比较现有列表实际能否一次取齐字段，禁止把摘要缺字段解释为日期清空。 |
| 本项目有哪些议题发生变化 | [glab issue list](https://docs.gitlab.com/cli/issue/list/) 默认只看开放项，MCP 列表默认全部状态且可能包括其他工作项类型 | 固定项目、类型、状态、时间边界，显式包含刚关闭项。工作台只展示进行中需求不代表采集可以丢失退出信号。 |
| 是否曾关闭又重开 | [来源状态事件](https://docs.gitlab.com/api/resource_state_events/) 能提供状态历史，可评估复用 [glab api](https://docs.gitlab.com/cli/api/) 的身份与传输 | 允许的固定只读请求必须显式指定方法，带参数时工具可能默认 POST。分别验证事件身份、授权、分页及顺序。状态历史不提供完整改期历史，后者缺证保持未知。 |

**与原设计的接口缺口。** ED02 §5 现有 authProfiles.mode 和 method/pathTemplate 面向 HTTP、浏览器、人工。若 CLI 仅承载已定义的 HTTP 操作，复用原操作并在可信装配中固定调用实现。纯 MCP 工具或高级 CLI 子命令不能伪装成 HTTP 路径。建议先用私有构建绑定按 Profile 摘要和 operationKey 关联受审实现。若无法满足原字段约束，仅留观察证据，待定向评审 ED02 私有格式后再允许执行。禁止发明占位 URL 或用字符串命令填入协议。

**可复核反例（本地纯合成推演）。** 初始按序 1、2、3、4，每页两条，读到 1、2 后，1 的更新时间移出本窗口。新序列 2、3、4，按偏移 2 续读只得到 4。页链结束、无重复仍漏 3。复跑公式：N 从 3 到 12，页长 k 从 1 到 N−1，移除首批任一元素，拼接原前 k 个元素及新序列下标 k 起的后缀。285 种刻意构造的情形均漏原第 k+1 项。此为算法反例，不能据此推算实际缺失率。没有快照或可证明的对账机制不得认定完整，更不能据缺失推删除。另测两端均为开放的两个序列，中途关闭再重开与全程开放只看端点无法区分。均未实跑目标工具或 WorkNerve。

### 四类读取实现共用什么（ED01/02 局部评审候选）

**建议保留 ED01 ReadPort 签名和 C08 Result/Failure。** 统一一次获准读取的调用与失败处理。平台负责把不同原生响应解释为可比较的来源观察，企业规则再判断业务语义。无需另立 Provider SDK，亦不要求所有来源遵守同一种分页或登录方式。

```mermaid
sequenceDiagram
  participant R as ED05 Runtime
  participant C as 平台 Connector
  participant P as 可信 ReadPort
  participant I as 获准读取实现
  R->>P: 绑定 TrustedExecution 与精确操作清单
  R->>C: readPage(ctx, request, port)
  C->>P: read(operationKey, params, signal)
  P->>P: 查验绑定、范围、参数、代次和预算
  P->>I: 仅调用已批准实现
  I-->>P: 原生结果与读取依据
  P->>P: 复核取消、身份与代次，校验错误和结构
  P-->>C: Result，失败不交 Mapper
  C-->>R: ReadPage 或 Failure
  R->>R: 完整单元校验、复核授权与原子提交
```

**三个绑定时间点**

1. 制作时，把操作契约固定到精确 Profile、operationKey、适用版本、参数和结果 schema、错误及分页契约、读安全证据。以项目 7 的议题 42 为例，项目由受信范围绑定，调用只提供校验后的 iid=42。企业定义单独决定 due_date 是议题截止日还是承诺交付日。
2. 安装时，Integration 校验 ED06 归档和获准实现闭包。每项操作只选一个已验证实现，固定其版本与配置。依赖缺失或版本变化不允许另寻默认工具。相同业务能力下可有多个候选操作；只有行为等价且独立验证通过才可保持同一操作契约。更换实现须重新核实主体、范围与游标，不改变原生对象身份。
3. 执行时，宿主从 C08 TrustedExecution 建立本轮受限端口，闭包持有授权、代次、精确引用、预算和凭据代理。operationKey 只能在当前能力的操作集中解析。参数不能替换来源、账号、命令、工具、查询模板或目的地。成功结果在平台侧解析为观察；运行证据绑定真实实现和版本、来源定位、观察时刻与授权范围。失败不产生空页。cancel 后丢弃迟到结果，按宿主能力终止任务。无法限制后台访问的实现不得获准常驻。

| 读取实现 | 可信侧固定内容 | 必须保留的差异 |
|---|---|---|
| CLI | 可执行文件、版本、参数模板、账户环境、结构化输出契约 | 退出码、输出截断、超时与交互提示。即使有有效 JSON，进程失败也拒收。 |
| MCP | 服务身份、版本、工具及输入输出 schema、身份会话 | 区分协议错误、工具 isError、结构缺失和摘要。依赖详情的操作不能接受列表摘要。 |
| 平台 SDK | 依赖摘要、受审方法、受控客户端与目标 | 隐式重试、自动翻页和内部连接也要计入预算。无法限制访问或取消时只复用纯解析部分。 |
| HTTP | 已核准方法、相对目标、参数位置、响应与跳转策略 | 分别校验状态、业务错误和正文，403 须结合来源证据识别限流或拒绝。 |

参考 [glab api](https://docs.gitlab.com/cli/api/)、[MCP Tools](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)、[GitLab MCP 详情变更](https://docs.gitlab.com/user/model_context_protocol/mcp_server_tools_work_items/)。glab api 同时具有 CLI 执行方式和 HTTP 操作语义。不得把四类实现设计为互斥的业务类型。

**ED02 增量选择。** 保留 v0.1 旧 HTTP 路径原样解码。候选新私有格式以互斥分支表达 HTTP 定位与受信操作引用，后者只含受信目录引用及其摘要，不含自由文本命令。认证模式同时指向已核验的身份绑定策略，不能拿 unknown 充当可执行模式。旧阅读器必须拒绝不支持的新格式。第一轮只验证宿主内私有绑定，是否升级 ED02 格式需等真实缺口和维护者批准。ED01、ED06、rc.2 均不在此修改。

**失败恢复。** 已识别失败由可信边界按 C08 白名单转换，拒绝直接相信工具自报错误码。unauthenticated 暂停重新认证；forbidden 立即停止受影响投影并重新核权；rate-limited 按获准等待策略处理；cursor-invalid 停止续读并按 ED05 恢复；contract-drift 暂停相关映射并交 ED07；transient 才执行有界故障重试。未分类异常停止本次读取，保留脱敏诊断，不冒充 transient。保留当前 registry 的旧返回投影，可信协调者在投影前取得细分结果。旧接口只给 unavailable 时不能反推失败原因。页令牌只用于本轮翻页，跨轮 checkpoint 仍归 ED05。

**实证限度（405ee841，Node 24.24.0，隔离临时目录）。** 通过 GitHub 读取 registry、read-unit-key、contracts/sources、contracts 包描述及原测试，用本地包链接运行 node --conditions=worknerve-source --test tests/integration/adapter-registry.test.mjs，4 项通过。将原测试 github.read 的 read 换成抛出带上述六个 code 的异常，依次调用 repository.read，未触发取消，6 项均返回 unavailable。只证明注册表异常路径丢失分类，不能断言完整宿主丢失权限事件。独立临时模型用四种合成响应各检查正常日期、明确 null、缺字段、项目错位、来源执行报错、过期授权代次、取消共 28 项断言，通过。示例只处理期望必需的日期字段，缺失后需分辨摘要、遮蔽或结构变化，不自动清空。无真实进程、网络、SDK 或 MCP 调用，模型自测不计 ED04 验收。

### 实施一的逻辑接口草案

以下为已有接口的装配说明，非 SDK 发布声明。所有调用受取消、资源上限、绑定与授权代次约束，来自插件的结果一律先校验。实例配置和生命周期归宿主，不能将下表全部暴露给插件。

| 端口 | 输入 → 结果与约束 |
|---|---|
| capability | ED01 CapabilityDeclaration 含 key、streamKey、dependsOn、modes、cursorContractVersion、operationKeys、scopeContractRef。依赖缺失或循环时受影响能力不可用。 |
| lifecycle | discover(可信目录) → inspect → install → bind → configure → enable → suspend/disable → uninstall。卸载先停调度、取消并失效旧代次。升级单独 stage → verify → activate 或 restore。 |
| connector / health | check(ctx, port) → ConnectionReport。仅检查获准能力，认证成功不代表资源可见。 |
| auth | 受信入口按实例和认证模式发起交互 → 账号核实、槽位引用、到期状态。插件声明支持模式，只收到绑定结果。 |
| resource | readPage(ctx, request, port) → ReadPage。port.read(operationKey, params, signal) 复核目标、参数、范围和预算，拒绝未注册操作。 |
| permission | 来源信号及 scope → 来源可读、拒绝或未知的证据。DD02 结合当前主体、对象、字段、用途和目的端决定实际投影。 |
| mapping | map(原生观察、精确规则、来源语义) → 候选事实、引用、未知、冲突。纯函数，无网络、模型或系统时钟。 |
| sync | plan(读单元、授权依据、checkpoint) → 页序列和末页候选水位。Runtime 才可提交。无增量保证时走经批准整窗，不伪造游标。 |
| evidence | observation → SourceRef、原生修订、定位与证据候选。运行重新采集，开发样本不得充当运行事实。 |
| verification | verify(候选摘要、独立固定预期引用) → V1–V4 与 S1–S4 报告。插件自检只作诊断。 |

装配先按精确包、版本、摘要、来源与能力解析，再确认实际绑定。多项命中无明确选择就拒绝，禁止按登记顺序取第一项。信任清单与插件自声明求交。只在完整依赖闭包中启用可选能力。卸载 Workshop 不影响已启用实例，卸载依赖平台只暂停依赖者，禁止自动换实现或回退为网页采集。

## 4. 企业工程、运行包与审批

企业维护工程独立存放 src/、profiles/、semantics/、rules/、tests/synthetic/、配置模板、锁文件和变更说明。地址、信任根、SSO 参数、资源范围等部署值进入受控企业配置，包仅指向配置槽。账号绑定、验证原样、人工审查记录、留出集分库存放。企业可维护自定义字段、流程、状态、时区、关系、过滤、恢复分类与提醒建议。规则只可缩小范围。提醒建议交由感知策略确认；审批流程只描述状态，不执行审批。

按 [ED06 §3](../adapter/ED-06-PACKAGE-AND-LIFECYCLE.md) 采用离线 tgz。最小逻辑布局如下，未用的可选目录省略。

| 位置 | 文件 |
|---|---|
| package/ | manifest.json、adapter-package.json、package.json、config.schema.json、dependency-lock.json、LICENSE、NOTICE、release-notes.md |
| package/dist/ | adapter.js 和实际使用的 rules/ |
| package/profiles/、semantics/、migrations/ | 仅批准的运行资产和必要迁移 |
| 包外可信渠道 | release-record.json、release-record.sig 或等价信任凭证、approval-record.json、可核验验证报告 |

合成示例 manifest.json，按 [rc.2 Manifest](../../reference/S1-RC02-05/schemas/protocol.json) 闭合字段演示，假设单一内含实现且无额外包依赖。

```json
{
  "id": "example.release",
  "version": "1.0.0",
  "protocolVersion": "1.0.0-rc.2",
  "dependencies": {},
  "capabilityKeys": ["requirements.read"]
}
```

操作、认证和摘要不塞进 manifest。adapter-package.json 采用既有 PackageDescriptor 候选格式 0.1，packageId/version 与上表一致，manifestPath 指 manifest.json，entrypoint 指 dist/adapter.js，configSchemaPath 指 config.schema.json。compatibility 固定 protocolVersion、sdkAbi、runtimeRange、testedCombinationsRef、targets。dependencies 锁定直接及传递依赖的 id/version/digest/kind/licenseRef，profiles、semanticAssets、ruleBundles 各为精确 ArtifactRef 列表。permissionRequest 列出能力、获准操作、源绑定槽、认证模式、数据范围和隔离级别。无迁移时 migrations 为空数组。示例能力可限定 streamKey 为 release、operationKeys 为 release.list、无前置能力、只读完整窗口，scopeContractRef 和 cursorContractVersion 均须明确。ABI、目标平台和真实摘要待实证，示例不可安装。

审批对象为最终归档字节、依赖闭包和获准能力。拒绝未知安全字段、未知主版本、重复键、路径越界、安装脚本、同版异摘要及自带信任根。报告不嵌入待测包。旧 schedule.json + report.json 仅沿预置许可入口使用，禁止自动包装成已批准通用包。

## 5. 工作坊交互与状态

用户先看到“已有适配 / 需要补证 / 未知系统”。匹配依据是可信目录中的平台、部署绑定、版本区间、流程和能力指纹。名称或域名相似不足以复用。完全匹配直接进入个人安装，部分匹配只补差异。

```mermaid
stateDiagram-v2
  [*] --> Planned
  Planned --> Checking
  Checking --> Blocked: 无许可或无安全入口
  Checking --> Observing: 许可有效且手动认证完成
  Observing --> Analyzing: 本地脱敏成功
  Analyzing --> Observing: 还有获准路径
  Analyzing --> Verifying: 有只读依据和回放许可
  Verifying --> Analyzing: 返回证据及覆盖限制
  Analyzing --> WaitingHuman: 业务问题
  WaitingHuman --> Checking: 答复后复核
  WaitingHuman --> Packaging: 排除未核实能力
  Analyzing --> Packaging: 证据充分
  Observing --> Paused: 到期或预算耗尽
  Verifying --> Paused: 限流或中断
  Paused --> Checking: 重验许可
  Paused --> Packaging: 只交接安全子集
  Packaging --> CandidateReady
  Packaging --> Partial
  Packaging --> Blocked
  Observing --> Cancelled
  WaitingHuman --> Cancelled
  CandidateReady --> [*]
  Partial --> [*]
```

图为 [ED02](../adapter/ED-02-PLATFORM-INSPECTION.md) 主路径投影。沿用原取消边，取消即中断 IO、释放会话并拒收迟到结果。Packaging 只交接候选 Profile。恢复读取 inspectionId、已完成 actionId、证据引用、待核问题和剩余预算，再核实主体及许可。账号切换建立新审查，不能续用另一人的会话、授权或游标。

1. **界定范围。** 受信控制器解析 permissionRef，展示目标、主体别名、允许来源、功能范围、观察和回放许可、存储期限、动作数、请求数、字节与截止时间。授权不明则停止相关路径。
2. **可见登录。** 用户在隔离的可信浏览器窗口自行输入密码，完成 SSO/MFA。认证期间停用观察，返回获准站点再确认身份。仅使用受信企业 CA 和正常证书校验，证书错误阻塞。会话由浏览器管理。若无获准持久认证方式，仅支持交互使用，不能承诺后台续读。
3. **多路径观察。** 按获准文档、用户实际操作及明确暴露的导航建立范围清单。按菜单、列表、详情、历史、附件元数据、状态、日期、关系、分页与增量分别记录。每一项标记已观察、已验证、拒绝、证据不足、预算暂停或不支持。按功能、流程版本、资源类别和字段结构去重，不收集全量业务内容。不用一条路径或成功总数声称全覆盖。
4. **自动化范围。** 只自动处理已批准且可证明无业务副作用的读取。方法名、GET、可见按钮或以前成功都不充分。标记已读、发消息、导出、审批、删除、修改和未知操作只作风险标记，阻止执行。新目标、重定向、跨域依赖或不明操作需重新核定，不能靠模型放行。无可信请求控制时改为获准人工材料或停止。
5. **核实。** 展示字段、流程、候选含义、支持证据、反例及影响能力。可确认、否决、保留 unknown 或暂缓。例：同一状态 30 在 L 表示开发完成，X 表示待评审，Y 缺证时保留原值并标未知。支持一次核实一组同适用域的问题，禁止跨流程推断。

### ED02 探索证据与脱敏

合成记录。payloadRef 仅在授权本地库解析，空正文也能记录结构限制。

```json
{
  "id": "ev-7",
  "inspectionId": "ins-1",
  "actionId": "act-3",
  "kind": "network-observation",
  "capturedAt": "2026-12-21T10:00:00+08:00",
  "targetRef": "target-demo",
  "sourceRef": "source-demo",
  "subjectAlias": "reader-a",
  "locator": "release.list#response",
  "payloadRef": "local:shape-7",
  "limitations": ["unknown-history"],
  "redaction": {"policyRef": "local-allow-v1", "status": "passed"},
  "derivedFrom": ["ev-6"]
}
```

ev-6 为同一次列表操作的 UI 观察。shape-7 只含获准结构，例如字段 shipOn、类型 date、可空、页续标记存在。操作与网络关联有歧义时记录 correlation-ambiguous，不据此生成可回放操作。人工核实另记 human-review，关联原证据。运行时另采真实 SourceRef、原生身份、revision、发生与采集时间、原值及定位，按原授权保留历史；revision 不作对象主键。

| 边界 | 允许保留 | 拒绝或降级 |
|---|---|---|
| 浏览器 → 本地观察 | 获准窗口的操作类型、控件角色、受控定位别名、动作关联 | 禁用认证页、输入值、键盘全文、剪贴板、截图、其他标签页、会话存储和第三方内容。 |
| 请求 → 结构 | operationKey、方法类别、参数名与类型白名单 | 丢弃完整地址、查询值、原始路径标识、头、Cookie、认证正文、签名参数。逐跳检查目标。 |
| 响应 → 结构 | 状态类别、获准字段路径、类型、可空性、分页存在性 | 不保存正文、消息、个人值、文件内容、令牌或原始 HAR。动态字典键也视为敏感值。超限、未知编码、二进制或解析失败时 withheld。 |
| 证据 → 模型、日志与导出 | 仅本地获准分析，默认结构与合成样例。日志仅结果码、随机关联 ID、耗时和预算。 | passed 不授予外发权。模型不可接收私有外传样本，不执行页面指令，无网络与批准权。withheld 只留无内容诊断。崩溃、调试、遥测和导出同样检查，发现泄漏立即阻断、隔离并处置。 |

参照 [Playwright 认证状态保护](https://playwright.dev/docs/auth) 和 [OWASP 日志排除项](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)。浏览器桥必须先证明认证隔离和采集前过滤，无法证明时不启用自动观察。无需模型也可从结构生成候选并人工完成。

## 6. 从候选到第二名用户

```mermaid
sequenceDiagram
  participant U as 接入人
  participant W as 工作坊
  participant V as 独立验证域
  participant M as 维护者与目录
  participant B as 成员B
  U->>W: 核实流程与字段并选择冻结
  W->>W: 固定输入与规则，构建一次
  W->>V: 交付候选原字节和摘要
  V->>M: 独立报告与能力限制
  alt 验证与维护者审批通过
    M->>B: 可核验的精确版本
    B->>M: 查验与安装，绑定本人账号并启用
    M-->>B: 独立授权基线与覆盖
  else 证据不足或失败
    V-->>W: 可披露的失败类别
    W-->>U: 补证或排除依赖能力
  end
```

优先复用完整制品，其次修订适用规则，再组合已批准组件。全新协议缺少可信 Connector 时只生成待开发基板和合成契约测试，进入企业源码审查，禁止自动安装模型生成代码。冻结输入含 Profile、语义、规则、SDK、操作与测试范围。建包后独立域以未见样本验证 V1 采集、V2 协议、V3 语义、V4 消费和 S1–S4 安全。报告按摘要、能力、环境、执行者、预期、实际、证据引用和限制记录。系统性安全失败拒绝整包。局部缺口仅可按依赖闭包排除，改变字节必须重验。人工语义确认与维护者发布许可分别记录。

**个人复用验收。** B 的电脑仅有获准制品、可信目录和必要平台实现，不安装 Workshop，不复制 A 的工作目录。B 依次查验依赖、安装、本人认证、核实账号与来源、选择范围、启用并建立全新基线。B 不运行 Inspector、Builder 或 AI。若 B 可见额外流程，只暂停该流程的未知映射，向维护者提交最小差异。其他已验证部分继续运行。若无人拥有发布权，候选留在私有工程，不能以个人安装代替批准。

### 低权限判据

先用独立模拟端固定真值。A 可看 R-101 的日期和附件元数据，B 仅可看日期，C 对该资源明确拒绝。客户端不接收完整 ACL 表。依次比较实际请求日志、授权投影、证据引用、搜索、计数、关系、缓存、订阅和绑定 Agent。B 不应获知附件是否存在。权限信号来自来源，插件声明只给出能力上界。

| 来源观察 | 内部处置 | 对用户的安全解释 |
|---|---|---|
| 401 或会话失效 | 暂停并重认证，旧代次作废 | 需要登录 |
| 明确拒绝 | 按受影响范围收紧授权，拒绝继续暴露 | 仅在可披露时提示权限不足 |
| 404 或隐藏式拒绝 | 无法可靠区分时 unknown；仅权威明确、允许披露时标不存在 | 不可用或无法确认，不泄露存在性 |
| 成功空页 | 仅当范围、页链、快照与覆盖均充分才可判当前可见范围为空 | 限定范围内为空，不能推断全局删除 |
| 字段缺失或值为 null | 区分明确空值、未提供、遮蔽、未知 | 不填默认值，不通过旁路推导 |

权限变化独立于普通同步。受信层按个人实例、绑定账号、源、scope、能力、授权代次隔离读写、游标和缓存，不改变 C08 身份编码。读取前、提交前、查询及投递时重验。收到撤权立即失效旧代次、停在途、关闭订阅并清理授权投影，不删来源历史。无法确认授权新鲜度时拒绝受影响消费。无撤权通知的来源必须说明检测窗口，不能宣称离线即时获知。重新授权重建适用基线，不恢复旧授权。

## 7. 三个最小接入样例

均为合成预期，平台文档用于确定对象和读取方式。部署版本、认证方式、分页与权限仍须逐实例验证。示例不表示已访问这些平台。

| 平台与获准读取 | 合成输入 → 原生身份与映射 | 范围、同步与反例 |
|---|---|---|
| [GitLab Issues](https://docs.gitlab.com/api/issues/) · 项目议题列表 | project=7、iid=42、state=closed、due_date=2026-12-25 → 来源实例与项目内议题 7/42，保留 closed 和纯日期。经流程核实才可映射交付计划 | 账号只读指定项目。页链完整后提交，更新时间重叠时按稳定身份与修订去重。另一项目同 iid 不合并，closed 不直接完成需求。 |
| [Confluence Cloud v2 Pages](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page/) · 获准空间页面元数据 | space=S、page=8、version=3、title=设计稿 → 来源实例与页面 8，修订 3。通过确认的显式引用关联 R-101 | 跟随获准分页，保留版本，默认不取正文。页面受限时不暴露标题。版本更新不表示审批完成。Data Center 另验，不套用 Cloud 协议。 |
| [Mattermost v4](https://docs.mattermost.com/api) · 指定频道帖子 | channel=C、post=P、root=Q、update_at=t → 来源实例与帖子 P，Q 为候选线程父项，保留编辑时间 | 仅获准频道，按获准历史窗口续读并重叠去重。父帖不可见则不显示关系。消息“已经上线”只作讨论线索，不改变发布事实，不调用标记已读。 |

GitHub 的现有受控 gh 路径可作后续实证候选。iCalendar 以整窗替换验证无需游标的能力。首个预算优先验证有账号差异的来源，公开匿名数据只能证明采集，权限隔离需另用独立 ACL 样本。三项纸面示例不能折算 EP-01。

## 8. 风险、迁移和退出点

| 风险 | 失败信号 | 防护与回退 |
|---|---|---|
| 迁移造成登记可用但业务链断开 | 解析成功、提交或 Context 丢失 | 先保留原 reader 和校验器，用同一合成输入离线对照旧新结果，禁止双提交；差异时退回旧装配。 |
| 兼容性与身份 | 原流被当新源、游标串用、重复提醒 | 保留 package、instance、sourceInstance、stream、scope、能力及 cursor 合约语义。显式判定 keep、transform 或 rebaseline，无法证明就停用或重建。 |
| 插件绕权或企业覆盖核心 | 使用自由请求、伪造登记、声明任意权限或替换受信依赖 | 封闭注册来源、校验依赖锁与操作，受信代理唯一执行。未证隔离的代码不得运行。 |
| Runtime 故障 | 卡页、限流、异常、单源耗尽资源 | 每源取消与预算、有限重试和退避。完整提交单元内原子写事实、证据、引用、覆盖、水位、receipt 和 journal；失败不推进，重启核对回执。 |
| 升级、卸载与恢复 | 旧进程回写、新版失效、旧备份复活权限 | 暂存并验证，冻结旧代次后原子切换。失败仅恢复受信兼容版本和可逆状态，重新核权。不可逆则停用重建。 |
| 语义漂移 | 旧计划错误进入 Agent | 依 ED07 隔离受影响断言和解释，补证、复验、重发、运行验证。知识修正不伪造业务事件。 |

### 实施顺序与放行条件

| 阶段 | 最小交付及依赖 | 不能据此声称 |
|---|---|---|
| 本轮 | 审查、Proposed ADR、验证设计 | 基线已修改或工程已授权 |
| 1 公共边界 | 决策通过后，仅在现有私有接口用合成注册项覆盖十类端口、缺插件启动、伪造拒绝、取消和生命周期。旧策略作回归，不接新平台 | 发布 SDK、新建空包、动态执行或已具备通用接入 |
| 2 工作坊 | 合成无文档 HTTP 系统、可见手动认证、两条不同路径、结构脱敏、证据、候选、人工核实、基板。真实 DSH 能力与独立留出分开验证 | 本地演示等同 EP-03/04，或允许访问企业 |
| 3 单一平台 | 先核 exact ABI、H4、宿主和来源授权，优先复用有边界的 GitHub 只读能力，验证加载、身份、过滤、续读、失败隔离和复用。无法获得范围时仅模拟 | 单源等同三平台或匿名读取证明 ACL |
| 4 企业复用 | 独立企业工程、精确包、两账号差异、升级撤权回滚、私有规则与验证样本。两用户原型提前在阶段 2 测 | 需要先建团队管理平台 |
| 5 真实试接 | 满足路线中对应试接条件并另获指定企业、账号、操作和数据授权，再做限定审查。日常试用另按 EP 门槛 | 本文已授权真实访问、业务写入或上线 |

阶段 2 的早期否决实验：冻结 A 的双路径候选后在无工作坊的 B 环境试用。若必须复制会话、重新分析或放宽授权，先修复复用边界，暂缓更多平台。若没有可复用读取组件，只能评估基板交接，不以此冒充成品复用。

### 现行门槛保持

[FR 与 P2](../FIRST-RELEASE-GATES.md) 均不改。沿 FR-02–04 检查身份、映射和运行，FR-05/06/07 检查生成、制品与纠偏，FR-08/10/11 检查权限、宿主与恢复，业务体验仍按原 FR、P2 及 Atlas 约束。EP-01 三个差异化真实公共平台、02 跨平台样例、03 指定未知源盲测、04 真实宿主、05 企业工程、06 双人隔离、07 业务消费、08 闭环纠偏均单独举证。未证项不降级为可用。保留 #10 历史材料的封存状态，不恢复旧分支或旧 SDK。

## 9. 独立验证矩阵

使用独立控制的模拟来源和 ACL、请求计数、冻结候选、预封存真值、隔离 A/B 用户目录及可控故障。检查出站账本、制品内容、前后 checkpoint/receipt、授权查询、推送和 Agent 输出。每个用例单独重置，再串联撤权与恢复。PASS 要求所有预期成立且可追证，FAIL 表示可复现违背，缺环境或未执行记 NOT RUN 并阻止相关放行。留出答案不提供给 Builder。

| ID | 注入或操作 | 必须观察到的结果，违反即失败 | 本轮 |
|---|---|---|---|
| 1 | 未登录 | 仅显示登录入口，业务请求为零 | NOT RUN |
| 2 | 登录过期 | 暂停，重验身份，旧代次结果不提交 | NOT RUN |
| 3 | 二次验证失败 | 保持未认证，无验证码记录或自动重试 | NOT RUN |
| 4 | 账号权限不足 | 明确拒绝不当空集，不提升权限 | NOT RUN |
| 5 | 资源不存在 | 仅权威可披露结论判不存在，不推全库删除 | NOT RUN |
| 6 | 资源不可见 | 遮蔽式 404 不可区分，无名称、计数或关系泄漏 | NOT RUN |
| 7 | 字段部分可见 | B 不含 A 的附件、引用或隐藏字段，允许日期保留 | NOT RUN |
| 8 | API 类型漂移 | 阻断受影响映射，保留最后可信水位并标限制 | NOT RUN |
| 9 | 页面结构变化 | 停止依赖旧定位的观察，无误点击或错误绑定 | NOT RUN |
| 10 | 分页中断 | 覆盖不完整，不提交虚假完整或删除结论 | NOT RUN |
| 11 | 游标失效 | 暂停续读，受控重建，不跨账号借用 | NOT RUN |
| 12 | 网络中断 | 退避有界，可取消，其他来源可继续 | NOT RUN |
| 13 | 恢复后重复读取 | 同一输入仅一次事实效果，无重复提醒 | NOT RUN |
| 14 | 订阅中撤权 | 缓存与订阅失效，迟到提交被拒，旧会话不可读 | NOT RUN |
| 15 | 版本或 ABI 不兼容 | 拒绝激活，安全旧版可继续或停用 | NOT RUN |
| 16 | 卸载平台插件 | 依赖者停止，其他来源独立，不偷偷改用网页 | NOT RUN |
| 17 | 工作坊候选未确认 | 阻塞项不能冻结为有效能力或安装 | NOT RUN |
| 18 | AI 错把测试日期当交付 | 反例阻止映射，不能进入任务 Context | NOT RUN |
| 19 | 未知字段或工作流 | 保留来源与 unknown，不编造语义 | NOT RUN |
| 20 | 触发疑似写入或带副作用的读 | 模拟端无业务变更请求，操作仅标风险 | NOT RUN |
| 21 | 脱敏失败 | withheld，无正文、模型输入和导出 | NOT RUN |
| 22 | 合成凭据哨兵进入异常输入 | 扫描日志、遥测、缓存与制品均无哨兵 | NOT RUN |
| 23 | 企业包尝试覆盖公共内核 | 安装前拒绝，无加载或副作用 | NOT RUN |
| 24 | 零平台启动及伪造登记 | 核心可运行，未知源和假绑定均拒绝 | NOT RUN |
| 25 | A 构建，B 全新安装 | B 无工作坊、无 A 的凭据和状态，独立基线可用 | NOT RUN |
| 26 | 冻结后替换字节或依赖 | 报告失配，拒绝激活并要求重验 | NOT RUN |
| 27 | 升级切换时崩溃 | 恢复唯一可信代次，不复活旧权限 | NOT RUN |
| 28 | 无效企业证书或越域跳转 | 阻止连接，不跳过证书校验或扩大许可 | NOT RUN |
| 29 | 切换账号再恢复观察 | 不继承旧账号证据访问、授权或游标 | NOT RUN |
| 30 | 卸载工作坊后再同步 | 已批准实例仍能同步，无模型或审查链依赖 | NOT RUN |

增补独立反例（均为 NOT RUN）：CLI 默认账号由 A 切到 B 时不得把 B 的记录写入 A；MCP 返回摘要或截断页时不得推进完整水位；工具描述变更或只读提示失实时不得直接调用；切换读取实现不得静默复用未证兼容的旧游标。

建议在获准实现中先复跑 tests/integration/adapter-registry.test.mjs、tests/integration/release-workshop.test.mjs 和 tests/host/dsh-native-session.mjs --workshop，再增加上述独立模拟场景。已有脚本不覆盖整张矩阵。每项保存基准 SHA、环境、候选摘要、主体别名、前置条件、步骤、独立预期、实际结果、证据引用、状态及复验人。

## 10. 待维护者决定

1. **公共边界。** 建议采用唯一 ED01 SDK 与受信注册，阶段一保留私有实现，平台清单移出通用逻辑。企业专用 Connector 保留同等审查通道。建议复用 ED01 ReadPort 与 C08 Failure，ED02 新私有分支单独评审。
2. **工作坊形态。** 建议确立独立可选工具包作为目标，先隔离现有 DSH 入口，待宿主与隔离证明后拆包。拒绝工作坊成为运行依赖。
3. **探索上限。** 建议允许多路径观察和有明确许可的无副作用只读验证。未知操作一律不主动执行，报告覆盖缺口。若要求自动证明账号可读全集，当前证据不足以接受该目标。
4. **交付责任。** 建议个人可产出候选，只有独立验证与获准维护者批准才能进入分发目录。首个价值判据是第二名低权限用户无需重复分析。批准上述选择不自动批准工程或企业试接。

| T-DoD | 本次架构增量状态 |
|---|---|
| TD-01 | 已列范围、非目标和后置边界，待确认 |
| TD-02 | 已给出职责图和依赖，独立包形态待决 |
| TD-03 | 已映射现有契约，正式 ABI、可信加载及浏览器桥尚未实证 |
| TD-04 | 已列状态、取消、恢复与提交边界，待并发和故障实跑 |
| TD-05 | 已有异构示例和反例，未做真实平台验证 |
| TD-06 | 已列独立预期，模拟环境及留出执行尚缺 |
| TD-07 | 四项决定待确认，结构与权限变化按 GOV-001 分级复审 |
| TD-08 | 尚无独立接手与复验结论，确认后回注原权威入口 |

本次只登记架构候选。已确认的 T02 状态不变。未达新增设计退出或工程启动条件。
