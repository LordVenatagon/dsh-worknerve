# ADR 0005 · 企业级 Adapter 工程底座、开放 SDK、原生工作坊与系统级资产演进边界

**2026-12-24，维护者交互会话确认方向并授权启动 Step 1 底座实施；2026-12-26，Phase-1 双插件物理拆分、无头工作区工作坊与日常工作台闭环实证归档（见 [§7](#7-phase-1-定型架构无头工作区工作坊与日常工作台闭环归档2026-12-26-维护者确认)）；2026-12-28，需求/本人/锚点驱动的代码与构建关联逻辑架构修订归档（见 [§8](#8-逻辑架构修订需求本人锚点驱动的代码与构建关联模型2026-12-28-维护者确认)）。** 本决定沿用 [T02 / ED-01～07](../ADAPTER-ENGINEERING-DESIGN.md)、[DD-08](../architecture/software/INTEGRATION-EVOLUTION.md#dd-08)、[T05 A03](../INTEGRATION-LIFECYCLE.md#t05-01--架构范围与跨层边界accepted-direction)、[PRODUCT-ROADMAP](../PRODUCT-ROADMAP.md) 与 [J06](../architecture/software/README.md#j06)，归档企业级 Adapter 公共内核、开放 SDK 契约、原生会话工作坊（含授权浏览器分层探索）及系统级 Adapter 边界的共识与分步路线。本文记录已确认的架构边界与设计决策，不代表真实企业平台或正式 FR/EP 验收通过。

## 1. 背景与目标

现有 [registry.ts](../../packages/worknerve/src/domains/adapter/registry.ts) 仅固定了 `'github' | 'icalendar'` 两个内部只读接缝，尚无法承接真实企业研发拓扑：

- **自研无文档需求平台 + 独立待办任务平台**：需求与任务分处两地、通过编号关联，且存在不关联任何需求的独立待办任务（其他任务类型）；平台无公开 API 文档，且常仅支持企业浏览器 SSO 会话态而非 PAT。
- **通用研发平台多实例组合**：如 GitLab（分支/MR/合并记录/Commit/Pipeline）+ **多个 Jenkins 实例**（按环境或业务线拆分）+ 公共与企业专属日历订阅（法定节假日、企业调休、封网期、发版窗口）+ 成员个人私有日历。
- **可信资产持续积累目标**：企业级 Adapter 与未来系统级 Adapter 的共同目标，是将接入能力、业务语义、跨平台关联、全企业研发规范与共享知识持续沉淀为版本化、可审查、可挂载的可信资产制品，使新成员和新 Agent 挂载制品并配置个人凭据后即可无缝接入，而非每次口头重复适应。

## 2. 核心架构决策

### 2.1 四层底座与「SDK / 核心 / 企业制品 / 工作坊」职责切分

1. **SDK（开放窄契约，先以 `@worknerve/contracts/adapter-sdk` 落地，API 经多平台实测稳定后再独立发布 `@worknerve/adapter-sdk`）**
   - 极薄、纯 TypeScript、零运行时/数据库/网络/模型依赖。
   - 定义执行接口（`SourceConnector`、`SemanticMapper`、`ReadPort`、`CorrelationExtractor`）、6 层企业资产 Schema（`AdapterPluginManifest`、`SourceTopologySpec`、`SemanticDescriptor`、`CorrelationRuleSpec`、`EnterpriseStandardSpec`、`AuthorityDeclaration`、`TrustedAssetPackageManifest`）、一等标准候选（`RequirementCandidate`、`TaskCandidate`、`CodeActivityCandidate`、`DeliveryRecordCandidate`、`CalendarCandidate`）及纯校验/规范化辅助函数。
2. **核心（WorkNerve 公共内核 — 7 项不变引擎与安全护栏）**
   - **开放插件注册与多实例装配**：一套公共插件（如 Jenkins、iCalendar、GitLab）可绑定 N 个独立 `SourceInstance`，各自隔离配置、游标、凭据槽与故障域。
   - **凭据托管与受限 `ReadPort` 能力注入（Credential Broker）**：支持三类运行时认证通道——`Auth-A`（PAT/API Token/CLI）、`Auth-B`（**个人本机保存的浏览器会话态 / SSO Cookie**，过期即 fail closed 提示重登，不绕过 MFA，绝不进制品/日志/外部模型）、`Auth-C`（免密公开/内网只读镜像）。Connector 仅通过内核注入的白名单 `ReadPort` 发起只读请求，碰不到明文凭据、SQLite 或其他用户上下文。
   - **确定性采集运行时**：统一调度、分页、窗口替换（如日历 `replace-window`）、退避重试、取消信号与重启断点恢复。
   - **标准数据内核与权威仲裁（C08）**：`work.requirement` 与 `work.task`（含无需求归属的独立待办）按 rc.2 原生语义均为独立一等实体；核心执行权威仲裁，例如 `delivery.build` / `delivery.deployment` 成功绝不改写需求或任务的正式完成态。
   - **通用多跳异步关系解析内核**：**内核与通用插件不写死任何企业的分支/Commit/合并记录关联规则**。Mapper 仅输出实体与原始外部线索（`LinkHint`）；核心按企业包注册的提取器/规则，支持**异步到达后的持久增量重算与多跳缝合**（如 `Jenkins 构建 → 分支/合并记录/Commit → 任务/需求`）。唯一命中落带证据的 `confirmed` 关系；同名/模糊命中降级为 `candidate` 待确认；目标未同步或无权查看时保留独立待办与原始线索，绝不编造需求或泄漏无权对象存在性。
   - **授权分区、撤权栅栏与演化分流**：按 `authorizationPartition / accessEpoch / generation` 实现撤权即停；升级企业制品时区分**两类演化**：
     - 映射/语义/关联/权威规则变更 → `mapping-correction`（触发 `KnowledgeGuard` 精准隔离受影响组并回放纠偏，不伪造业务事件）；
     - 纯全企业规范/文档/消费提示/日历规则变更 → `standard-refresh`（版本审查与摘要锁定后直接刷新 Trusted Asset Registry 投影，不隔离历史业务事实）。
   - **Trusted Asset Registry & Business Context 投影**：按外部锁定摘要加载资产包（拒绝制品自报批准、拒绝含秘密字段），向工作台和绑定 Agent 按需投影语义词典、全企业规范与企业日历规则。
3. **企业级 Adapter 制品（6 层业务内容，零秘密）**
   - **层 1 · 平台接入与拓扑**：多实例拓扑清单（自研需求/待办、GitLab、Jenkins × N、公共与企业专属日历等）、公共插件引用、自研自定义 Connector。
   - **层 2 · 对象与语义解释**：`SemanticDescriptor`（企业状态/阶段/日期/独立待办类型定义）与确定性 `Mapping Rules`。
   - **层 3 · 跨平台关联与身份对齐**：由工作坊通过 Skill + 对话结合真实样本确定并固化的多跳关联规则与人员身份对齐规则。
   - **层 4 · 全企业规范与共享知识**：Git 提交规范、分支/MR 规范、发版窗口与企业工作日历叠加优先级（如企业封网/调休 > 法定节假日 > 周末）、通用文档标准与知识链接；**双向复用**（读时支撑解析，执行时注入新人与 Agent 上下文）。
   - **层 5 · 权威边界与消费提示**：属性级来源权威声明，以及面向工作台和 Agent 的术语说明与呈现提示（纯数据，非可执行指令）。
   - **层 6 · 证据、回归样例与治理元数据**：规则依据与追溯、脱敏正反例集、Manifest、精确依赖与外部审批锁定的 SHA-256 摘要。
   - **明确划出制品之外的 4 类个人/运行态数据**：个人凭据与 Cookie（含带 token 的私人日历 URL）、个人关注与偏好、成员本机游标/缓存/已提交事实、单业务系统垂直资产。
4. **接入工作坊（DSH 原生会话绑定 + 真实授权浏览器分层探索）**
   - 第一大版本不做重前端面板，采用 DSH 原生会话绑定（`platform-inspector` / `adapter-builder` / `adapter-evolution` Skill + 窄工程工具 + 轻量人工确认）。
   - 真实授权浏览器探索纳入必达目标，分三层控制：
     - **L0 被动观察**：用户在已授权浏览器正常浏览列表/详情/翻页，本地被动捕获 DOM 与网络请求并自动剥离敏感头；
     - **L1 白名单只读探测**：仅对 L0 观察且确认为查询的接口执行受控探测（兼容自研平台常见的 HTTP `POST` 查询）；
     - **L2 修改类 / 副作用不明操作**：默认拦截，需人工显式确认，且绝不编入日常只读同步清单（同步 Adapter 严格 `readOnly: true`）。

### 2.2 开放接口与信任模型取舍（替代第一代重型 R3 沙箱）

- 自研无文档平台存在自定义认证、分页与复杂状态逻辑，允许外部通过清晰 SDK 接口实现两档扩展：**L1 纯配置/规则覆盖**（GitLab、多 Jenkins、iCal、关联正则与规范）与 **L2 企业自定义 TS 代码**（自研平台 Connector/Mapper）。
- 第一代**不建设重型 R3 不可信代码沙箱**，并明确声明**不支持自动运行未经审查的外部或模型生成代码**。安全由三道边界保障：① 流程边界（独立验证 + 维护者代码审查 + 外部摘要锁定后方可安装）；② 能力注入边界（内核通过受限 `ReadPort` 与 Credential Broker 收口凭据、域名与只读操作）；③ 稳定性边界（外部企业制品装载位于可信宿主装配/独立验证/可选子进程层，不破核心静态编译边界）。

### 2.3 系统级 Adapter 与企业级 Adapter 的关系（底座统一、制品分层）

- **本阶段不实施系统级 Adapter 业务功能**，但架构边界在此正式定型：**共享同一套底层可信资产骨架，不揉成同一个大制品包**。
  - **为什么底座统一**：复用同一套 `TrustedAssetPackageManifest`（`scope: 'enterprise' | 'system'`）、摘要信任审批、Trusted Asset Registry 分层叠加投影、Credential Broker 与工作坊生产/演进机制。
  - **为什么制品分层独立**：全公司共享 **1 份企业级 Adapter**（横跨平台、研发效能团队维护、全员挂载），而具体业务系统（支付、订单、结算等）有 **N 份系统级 Adapter**（按需挂载、各系统 Owner 高频迭代、承载单系统领域知识/工作流/DB与测试环境资源描述、遵循 T05 A03 独立权限边界，系统级包可声明依赖企业级包但独立发版与授权）。
  - **叠加优先级约束**：系统级规范可以对企业级规范做**补充与收窄**（例如某核心系统增加双跑脚本或双人 Review 要求），但**不得放宽或覆盖企业级的安全与权威红线**（如企业封网禁发策略、来源权威仲裁规则）。
  - **与外部专业工具插件的对称镜像边界（留待系统级专项细化，不阻塞当前目标）**：企业级 Adapter 偏**入站采集**（外部平台 → 核心），而未来系统级 Adapter 还需面向**外部专业工具插件**（如数据库连接插件、SSH 诊断插件、工作流整合插件）提供**出站资源与上下文暴露接口**（核心按当前授权把非秘密资源描述与任务上下文交给专业插件执行，凭据仍由本机 Credential Broker 独立按资源托管，执行证据回流核心）。本阶段不预先定死 DB/SSH/工作流插件协议，仅在资产包 Schema 预留非秘密的 `resourceDescriptors` 轻引用槽并保持按资源隔离的 Broker 边界。

### 2.4 关于前端工作台任务契约的跨会话记录

- 按 rc.2 原生语义，`work.task` 是不强制依赖 `requirementId` 的独立一等实体；前端工作台骨架理论上不应把所有任务绑定为 `requirementId` 必填。
- 为保持与并行前端工作台会话零冲突，本分支**不修改** `packages/contracts/src/nextgen.ts` 与 `packages/dsh-plugin/src/client/`；新底座与 Business Context 投影原生支持独立待办任务并优先通过绑定原生会话 Agent 闭环消费，后续由前端工作台按需演进独立待办/全局任务视图对接。

### 2.5 传输策略、跨版本声明/探测、双网离线基板与工作坊更新闭环

1. **传输层最小原则（REST / CLI / MCP 取舍）**：
   - **官方稳定 REST / JSON 薄适配（首选日常同步）**：GitLab REST `/api/v4`、Jenkins Remote JSON `/api/json?tree=...` 与 iCalendar 采用 Node 原生 `fetch`（经内核受限 `ReadPort`）及预打包轻量解析库（`ical.js`），**零运行时公网依赖、零外部二进制运维、天然支持多实例与即时撤权**。
   - **成熟本机 CLI（可选策略）**：如 GitHub 继续复用已验证的本机 `gh` 通道；核心仅核验本机可用性与当前账号归属，不替用户安装或托管外部 CLI。
   - **外部 MCP Server**：不作为日常确定性同步主通道（避免丢失稳定 ID/游标或将凭据与写能力留在外部进程），保留给工作坊临时探索或未来系统级出站工具。
2. **连接管理边界**：WorkNerve 统一管多实例拓扑、`allowedHosts` / `operationKeys` 白名单、凭据/Cookie/CLI 句柄、健康诊断与撤权即停；不替第三方工具做进程守护或包管理。
3. **指定目标版本 + `check()` 实测探测 + 优雅降级**：
   - 维护者在拓扑配置中可显式声明 `targetPlatformVersion`（例如外网准备离线基板时直接指定内网的 `gitlab-15.11`、`jenkins-2.387`、`jenkins-2.440`），外网按声明版本选择兼容策略并跑离线模拟验证；
   - 进入内网后，每个实例运行 `check()` 实测真实服务端版本与可用字段/插件（如 Jenkins Git BuildData / Parameters）；若存在版本漂移或缺失字段，如实报告限制并按最小可用线索降级，绝不崩溃或伪造数据。
4. **双网离线交付与成员首次绑定流程**：
   - **外网备基板 → 内网验证固化**：外网生成 100% 离线自包含的底座、公共插件与按目标版本预配的候选企业基板草案；带入内网后支持重绑定真实内网域名/范围、真实 `check()` 探测与验证（纯隔离无模型内网支持授权浏览器导出严格脱敏的纯结构观察包回外网生成草案，再回内网留出验证），最终在内网审查并锁定最终 SHA-256 摘要分发。
   - **成员首次安装**：先安装公司分发的零秘密企业基板，再**严格按基板清单**检查本机已有工具（如 `gh`）或引导配置本机个人凭据（Auth-A Token / Auth-B 本机 SSO Cookie / Auth-C 免密），不扫描无关本机软件。
5. **工作坊全生命周期更新能力（Evolution）**：工作坊不仅负责首次接入，必须一等承接四类更新：
   - ① **平台升版 / 字段漂移**：定位受影响 `groupKey`、修订版本兼容/映射规则、留出回归，走 `mapping-correction` 触发 `KnowledgeGuard` 精准纠偏；
   - ② **实例拓扑增删**（如新增第 3 套 Jenkins 或企业封网日历）：增量更新拓扑并重签摘要，不重置已有其他实例的游标与凭据；
   - ③ **全企业规范/日历更新**：走 `standard-refresh` 分流，审查重签后直接刷新 Trusted Asset Registry 投影，不隔离业务事实；
   - ④ **双网离线升级与安全回滚**：支持外网产出离线升级包带入内网验证重签，成员升级失败可回滚至上一获准版本，且回滚绝不恢复已撤权数据或已知错误解释。

## 3. 分步交付路线（Step 1～4）

1. **Step 1（本轮启动）**：开放 SDK 契约（`@worknerve/contracts/adapter-sdk`）+ 公共内核（开放插件注册表与多实例绑定、受限 `ReadPort` 与 Auth-A/B/C Credential Broker、一等独立待办与通用多跳异步关系解析引擎、Trusted Asset Registry 与演化分流）+ 完整自动化验证。
2. **Step 2**：通用平台插件底座（GitLab 插件、多实例 Jenkins 插件、iCalendar/企业日历插件迁入开放 SDK、已有 GitHub 插件对齐同一契约）。
3. **Step 3**：接入工作坊升级（DSH 原生会话绑定 + 真实授权浏览器 L0/L1/L2 分层探索 + 对话式规则核实 + 企业 Adapter 组装与独立验证）。
4. **Step 4**：端到端闭环验证（先在本地模拟「自研无文档需求 + 独立待办双源平台 + GitLab + 双 Jenkins 实例 + 企业/个人日历」全链路回归，随后具备完整条件在隔离本机环境开展真实平台探索验证）。

## 4. 核验与回退边界

- **验证**：`pnpm typecheck`、`pnpm check:deps`、`pnpm build`、`pnpm architecture-check`、`pnpm test` 及 Step 1 专属集成回归（覆盖多实例隔离、Auth-A/B/C 凭据与撤权即停、异步多跳缝合与重名 `candidate`、无需求独立待办与无权目标隐私保护、权威仲裁阻止构建改写需求完成、企业/系统分层资产投影与零秘密校验、映射纠偏 vs 规范刷新演化分流）。
- **回退**：本轮仅新增开放 SDK 子入口与可逆内核模块，不改现有 rc.2 Schema、`packages/contracts/src/nextgen.ts`、已有 R-101/NextGen 路径、冻结 Atlas 原件或根 workspace 锁文件；回退只需还原对应提交。

## 5. 补充确认决策（2026-12-24）

1. **自定义工作台图层作为工作坊原生能力**：
   - 在 Layer 6 增加可选、纯声明式、零秘密的 `layers?: CustomLayerSpec[]`（企业级默认图层预设），并支持按主体隔离持久化在 SQLite `personal_custom_layers` 中的个人自定义图层（撤权时原子清除，永不污染共享企业包、永不放宽权限）。
   - 纯图层变更归类为 `standard-refresh`（免 `KnowledgeGuard`）；DSH 工作坊提供 `worknerve_workshop_define_layer` 工具与受 owner 鉴权保护的 `GET /__worknerve_enterprise/layers` 只读投影接口，供前端工作台骨架按需渲染与演化。
2. **交互式 IM（如 Mattermost 全功能收件箱/直接回复）独立立项边界**：
   - WorkNerve 保持以研发交付观察与时间线工作台为核心，企业 Adapter 严格保持 `readOnly: true`；`public.mattermost` 仅作为可选只读讨论线索来源。
   - 以“不再打开 MM 客户端”为目标的双向消息交互与受控回复能力不混入 WorkNerve 只读内核，留待独立项目/插件演进。

## 6. 统一主干、独立三包与 DSH 原生深度融合决策（2026-12-25 维护者 `/grill-me` 确认）

为消除早期原型中出现的双库拍扁胶水、假需求壳、重型前端大抽屉与硬编码身份偏差，维护者逐项确认以下 8 项正式工程决策，作为当前阶段及后续交付的权威基准（取代 §2.4 中“暂不演进 `nextgen.ts`”的临时过渡约束，同时对已有 R-101/NextGen 合成回归保持向后兼容）：

1. **统一单一数据主干，废除双库全量拍扁胶水**：
   - 升级 `packages/contracts/src/nextgen.ts` 与 `packages/contracts/src/adapter-sdk.ts`，以单一 SQLite WAL 存储（`enterprise-adapter.sqlite`）配合 `C08 KnowledgeGuard` 与统一 `BusinessContextService` 作为唯一授权消费主干；
   - 彻底废除 `STANDALONE-TODO` 与 `ENTERPRISE-INIT` 假需求壳，原生承载一等 `standaloneTasks`、无阶段需求（允许空 `phases`）、属性级 `provenance`、`dataQuality`（`fresh`/`stale`/`quarantined`）、`candidateRelations` 歧义边与 `hostArtifacts` 宿主执行产物引用。
2. **三层独立 DSH 插件包（无硬塞预设基础企业包）**：
   - `@worknerve/dsh-plugin`：日常精简工作台底座（工作台 UI + 公共平台插件 + 统一 Business Context + 个人凭据 + 透明企业包视图，不含工作坊构建器）；
   - `@worknerve/dsh-workshop-plugin`：独立可装卸接入工作坊插件（负责零 Playwright 依赖的纯 CDP 本地 Chrome/Edge L0/L1/L2 浏览器探索、L1 声明式配置 + **L2 自定义 TS/JS Connector/Mapper 工程编译与独立 Holdout/Oracle 验证器**、双网离线重绑定与插件打包）；
   - `@worknerve-enterprise/<org>-adapter`：工作坊产出的独立标准 DSH 插件包（携带 `manifest.json`、编译后的 L2 自定义 Connector（如有）、独立验证报告 `ValidationReport` 与外部人工批准 SHA-256 摘要，在 DSH `插件 -> 已安装插件` 原生可见并可升级/回滚/卸载）。
3. **动态主体身份去硬编码 + 移除重型大抽屉**：
   - 移除 `cordis.patch.yml` 中的 `subject: zhou` 硬编码；运行时按当前连接源账号/本机身份动态绑定并严格按主体隔离授权分区，支持换号切换与 `leaveSpace` 原子清理；
   - 移除重型全屏 `workshopStudio.ts` 抽屉；工作台首次进入在需要登录时仅展示轻量「连接清单」与透明已安装 Adapter 内容，工作坊审批打包与 Auth-A 凭据输入统一收敛为 DSH 对话内原生轻量确认/掩码弹窗。
4. **底部常驻半透明原生会话输入栏（零自定义快捷键冲突 + 对象定位 + 双轨工作区路由，对齐 [ADR-0007](0007-worknerve-formal-kernel.md)）**：
   - 底部半透明常驻原生会话输入栏同时承接对象瞬时定位（保留 P2 `I-04`）与直接发起/衔接原生 DSH 会话（`startSession(workspaceId, { prompt })`），严禁拦截 `Ctrl+K` / `Cmd+K` 等宿主自定义快捷键；
   - **双轨工作区路由**：纯需求观察、进度汇总或临时业务询问自动归入 WorkNerve 自动维护的专用观察工作区 **`WorkNerve 业务观察`**（`~/.dsh/worknerve/observation-workspace`），避免污染真实代码仓库工作区；仅在明确需要操作/排查具体代码仓库并命中本机项目文件夹时路由至对应真实项目工作区（支持下拉手动改选），首轮即自动绑定业务目标。
5. **全局已有 DSH 会话 4 维客观识别**：
   - 后台扫描本地已有 DSH 会话，综合 `git branch --show-current` / `git remote`、会话标题、会话内提及的需求/任务编号与工作区路径生成带依据的待确认关联推荐，在原生右侧栏 **`需求简要`**（`conversation.session.panel.section`）与工作台提供单条/批量确认，绝不静默错绑。
6. **完整 T04 统一 Business Context 与宿主执行证据回流**：
   - 通过 DSH 官方 `systemPrompt.context()` 自动注入精炼主目标上下文（含来源、时效、缺口限制与企业规范，撤权即空串 fail-closed）；
   - `worknerve_current_business` 升级为有界按需图谱遍历（`traverse`）、属性级证据溯源（`evidence`）、4 态能力诊断（`capabilities`）与反馈入口（`feedback`）；
   - DSH 会话轮次状态与工作区 git 分支/提交/PR/变更文件引用作为 `hostArtifacts` 回流业务地图，严格区别于企业正式完成态。
7. **贯通 T06 / ED-07 / PER-002 / T05 全链路闭环**：
   - 统一反馈入口自动分流为个人感知规则 `PER-002`（按主体持久化并支持撤权清理）与企业语义/映射异常 `ED-07`（脱敏候选 → `KnowledgeGuard` 按 `groupKey` 精准局部隔离 → 工作坊修订与独立验证器回放 → 升级恢复）；
   - 接通升级失败自动回滚、失信摘要阻断（`known_bad_digests`）、双用户严格隔离与 `leaveSpace` 原子清理。
8. **并行前端边界与统一视觉交互语言**：
   - 保持工作台地图画布核心渲染与手势模块（`map/`、`camera/`、`layers/`）最小改动，仅通过干净的契约扩展与外围壳层对接，保障与并行前端工作台会话平滑合流；
   - 固化全仓库唯一的认知心理学前端设计语言 [FRONTEND-DESIGN-LANGUAGE.md](../FRONTEND-DESIGN-LANGUAGE.md)（融合 Atlas 4.5.6 基线与 NextGen V2 Wave 5–7 认知空间场/统一透镜规范、单入口 `Adapter` + 后台自动同步、居中 `.wn-status` 首次引导与类 Skydive 极简原位联动输入栏），后续所有前端与插件界面统一遵循，不再各自重造风格。

## 7. Phase-1 定型架构、无头工作区工作坊与日常工作台闭环归档（2026-12-26 维护者确认）

- **状态（Status）**：Accepted & Verified（Phase-1 工程实现与本机隔离 DSH 宿主端到端实证定型；本节代表当前生效的权威实现契约，覆盖本地模拟与宿主闭环，不代表真实企业生产接入或正式 FR/EP 发布签收）。
- **核心理由（Rationale）**：全员日常业务观察与低频 Adapter 研发演进在安全信任面、包体积与交互心智上高度异构。将工作坊物理拆分为纯无头、按受信任工作区隔离挂载的可选插件，并将个人图层、从源拉取更新、身份对齐与网络/证书诊断收口至精简日常插件，既确保日常运行态零构建器膨胀与普通代码仓零工具污染，又使企业 Adapter 同时具备标准 Git 源码仓可审查演进与自包含 DSH 插件分发能力。
- **替代关系（Superseded Alternatives）**：
  1. **替代临时独立工作坊前端面板（Standalone Workshop GUI Panel / `client.js`）**：早期迭代曾尝试为工作坊插件打包独立自定义前端面板与重型工作坊抽屉，实测暴露出与 DSH 原生会话动线割裂、造成「面板 vs 对话」双入口分裂且拖累客户端包体积的问题；现正式废除工作坊独立 `client.js` 与一切独立工作坊 GUI 面板，统一由纯无头 `@worknerve/dsh-workshop-plugin` 配合 `@worknerve/dsh-plugin` 在 DSH 原生对话插槽中的单锚点渐进引导承接。
  2. **替代全局无差别暴露工作坊工具**：废除在宿主全局 `ctx.tools` 向所有工作区无差别暴露探测/构建工具的过渡做法，升级为基于 SQLite 白名单的按 Agent 动态挂载与执行期 `assertWorkspaceAllowed` 双重 fail-closed 门禁。
  3. **替代 §5.1 中「日常个人图层依赖工作坊工具」的早期耦合假设**：日常自然语言个人自定义图层（`personal_custom_layers`）正式下沉为 `@worknerve/dsh-plugin` 原生日常能力，零工作坊插件依赖即可在顶栏直接预览与保存；工作坊中的 `worknerve_workshop_define_layer` 专职编排写入共享企业包 Layer 6 `layers` 的团队级预设图层。
  4. **替代散落磁盘 JSON 状态文件**：废除 `package-history/*.json`、`session-bindings.json` 等文件级运行态胶水，统一持久化至 SQLite WAL（仅受信任工作坊工作区内保留 `.gitignore` 忽略的零秘密 `.worknerve/workflow.json` 6 步可恢复检查点，且每次读取均以客观运行态事实优先对账）。

### 7.1 物理双插件拆分（Physical Two-Plugin Split）

1. **精简日常底座 `@worknerve/dsh-plugin`（构建产物 `packages/dsh-plugin/dist/dsh/{host.js,client.js}`）**：
   - 面向全员日常业务观察、成员凭据接入与原生会话上下文注入；宿主入口静态**零引入** `adapter-packager`、`cdp-explorer`、`workshop-tools`、`l2-hot-loader`，**零 Workshop 构建器 / Ajv 编排器 / TS 编译器体积膨胀**。
   - 内置 SQLite WAL 持久化底座（`PersistentAdapterFoundation`）、公共平台只读插件、统一 `BusinessContextService`、成员日常只读工具（`worknerve_sources_status`、`worknerve_connect_source`）、从源拉取安装器与前端工作台 UI，仅暴露受控动态扩展挂载点 `ctx.worknerveEnterprise.activateWorkshop()`。
2. **纯无头工作区隔离插件 `@worknerve/dsh-workshop-plugin`（构建产物 `packages/dsh-plugin/dist/dsh-workshop/{host.js,skills/}`）**：
   - **零 `client.js`、零自定义工作坊 GUI 面板**；作为独立 DSH 插件按需安装、启停或卸载，卸载后丝毫不影响日常工作台与已安装企业连接包的正常运行。
   - 物理独占零 Playwright 依赖的纯 CDP 本地浏览器 L0/L1/L2 只读探测器、L2 自定义 TS/ESM 连接器热转译器、独立无凭据子进程 Holdout 验证器、企业插件打包器以及 12 项工作坊工具与 6 项内置技能（对齐 [ADR-0007](0007-worknerve-formal-kernel.md)）。

### 7.2 零信任工作区隔离、按 Agent 工具注册与紧凑上下文

1. **零信任 SQLite `workshop_workspaces` 白名单**：
   - 仅默认创建的专属工作区 `WorkNerve Adapter 工作坊` 以及用户在「空间与连接管理」抽屉中显式确认绑定的本地 Adapter 仓库目录（写入规范化路径至 SQLite `workshop_workspaces` 表并维护零秘密标记 `worknerve-adapter.workspace.json`）具备工作坊信任资格。
2. **按 Agent 动态注册 + 全量 12 工具 Fail-Closed `assertWorkspaceAllowed`（对齐 [ADR-0007](0007-worknerve-formal-kernel.md)）**：
   - 宿主监听 `agent/created` 与会话轮次启动事件，实时解析当前会话工作区路径；仅在命中受信任白名单时通过 `agent.ctx.tools.register` 向该会话实例挂载全部 **12 项 `worknerve_workshop_*` 工具**（`worknerve_workshop_workflow`、`worknerve_workshop_discover`、`worknerve_workshop_probe_source`、`worknerve_workshop_request_probe_credential`、`worknerve_workshop_probe_portal`、`worknerve_workshop_probe_browser`、`worknerve_workshop_assemble_adapter`、`worknerve_workshop_build_adapter`、`worknerve_workshop_preview_candidate`、`worknerve_workshop_define_layer`、`worknerve_workshop_evolve`、`worknerve_workshop_publish`）。
   - 全部 12 项工具在每次调用入口均强制执行 `assertWorkspaceAllowed` 二次校验（工作坊插件未激活、`workspaceRegistry` 缺失或工作区路径不在白名单内一律 fail-closed 阻断），确保普通业务代码仓库与日常 `WorkNerve 业务观察` 工作区 **0 工作坊工具暴露、0 上下文串扰**。
3. **紧凑 `<worknerve-workshop-context>`（`< 400` tokens）与 6 项延迟加载技能**：
   - 仅在受信任工作坊工作区内通过 `systemPrompt.context` 注入 `<worknerve-workshop-context>`（严格控制在 **`< 400` tokens**），携带与运行态对账后的 6 步工作流状态摘要及约 80 tokens 的延迟加载技能索引，Agent 按需读取完整 `SKILL.md`：
     - `worknerve-adapter-init`：6 步可恢复循环初始化向导（`S0_DISCOVER` → `S1_PROBE` → `S2_AUTHOR` → `S3_DRY_RUN` → `S4_APPROVE` → `S5_MEMBER_VERIFY` → `COMPLETED`）；
     - `worknerve-platform-inspector`：门户接口与本地浏览器 L0/L1/L2 只读结构探测；
     - `worknerve-adapter-builder`：6 层零秘密 `manifest.json` 与 L2 TS/ESM 只读连接器编排；
     - `worknerve-standards-curator`：从企业研发文档/Wiki 提炼 Layer 4 企业规范与 `docLinks`；
     - `worknerve-adapter-evolution`：ED-07 异常分流、`KnowledgeGuard` 局部隔离纠偏、内网重绑定与安全回滚；
     - `worknerve-member-onboarding`：Auth-A/B/C 零秘密个人凭据接入引导。

### 7.3 双形态 Adapter 全生命周期（Repo-First Git 源码仓 + 自包含 DSH 插件包）

1. **Repo-First Git 源码树形态**：
   - `syncAdapterSourcesToWorkspace` 将工作坊编排产物同步为可直接提交至内网 Git 仓库的标准零秘密工程结构：自动维护 `.gitignore`（排除 `.worknerve/`、`*.sqlite*`、`.env*`、`node_modules/`、`dist/`）、`README.md`、`package.json`（写入 `worknerveSdkRange`、`files` 发布白名单及零依赖静态结构与秘密扫描脚本 `check:manifest`，并无损保留用户配置的 `publishConfig` 与 `private: false`）、`worknerve-adapter.workspace.json`、`manifest.json` 及可选 `connectors/*.ts`，任何内联秘密或非法路径在落盘前直接拒绝。
2. **自包含 `@worknerve-enterprise/<slug>` DSH 插件制品与成员从源拉取（Pull-from-Source）**：
   - **独立验证与本地 Profile 安全挂载**：经独立无凭据子进程 Holdout 验证与本机人工确认 SHA-256 摘要后，生成携带 `manifest.json`、`approval.json`、可选 `validation-report.json`、预编译 `connectors/*.mjs` 与零依赖 `@worknerve/contracts/adapter-sdk` 运行时垫片的自包含 DSH 插件包；通过 `link:` 与 `dsh.profile.bundles` 注册至当前 DSH Profile，并在 Windows 环境下通过 `lstatSync().isSymbolicLink()` 区分 `unlinkSync` / `rmdirSync` **安全解除 NTFS Junction**，严防 Electron/Windows 下递归 `rmSync` 穿透软链接误删源码目录。
   - **SDK 兼容门禁（`checkAdapterSdkCompatibility`）**：安装与启动装载统一核验 `worknerveSdkRange`（支持 `^`、`~`、`>=` 等语义化版本约束），对不兼容主版本（如 `^2.0.0`）立即 fail-closed 拦截并给出明确升级提示。
   - **成员零工作坊从源拉取安装（`POST /__worknerve_enterprise/install-from-source`）**：强制同源/CSRF 请求头校验，支持直接从**本地目录、内网 Git 仓库 URL 或内网 npm Registry** 拉取候选包；npm 拉取强制附加 `--ignore-scripts` 阻断第三方生命周期脚本，归档解包层执行严格的 **Tar-Slip 路径逃逸与符号链接拦截**；采用「先预演（stage 展示摘要、拓扑差异与验证报告）→ 后人工批准（approve）」两阶段闭环，兼容版本升级（如 `v1.0` → `v1.1`）自动保留同名 `sourceInstanceId` 已配置的本机个人凭据（`preservedSourceIds`）。

### 7.4 日常工作台独立闭环能力（无需安装工作坊插件）

1. **顶栏自然语言个人自定义图层（`personal_custom_layers`）**：顶栏 Omni-Bar 内置确定性中英双语意图解析（`parsePersonalLayerIntent`），输出结构化筛选条件摘要（零原始口语提示词回显），经 `GET/POST /__worknerve_enterprise/personal-layers` 完成预览、保存、列表与删除；数据按主体严格隔离在 SQLite `personal_custom_layers` 中，撤权时立即返回 403 fail-closed 并原子清理。
2. **跨平台本地观察者身份对齐（`subject_viewer_identities`）**：通过 `POST /__worknerve_enterprise/viewer-identity` 将当前主体与跨平台人员身份显式确认绑定（持久化于 SQLite `subject_viewer_identities`，同步反映于 `capabilities.viewerIdentity` 与 `GET /__worknerve_next/viewer`，传入 `null` 可干净解绑），仅用于校准「我的工作」与个人注意力排序，绝不篡改企业事实快照。
3. **内网 TLS / 自签名根证书诊断与 VPN 聚焦/在线恢复**：`classifySourceNetworkError` 自动识别内网自签名/私有根证书异常（`tls-untrusted-ca`，原位提示 `NODE_EXTRA_CA_CERTS` 信任配置）、DNS 故障、超时与 401 鉴权失效；结合窗口聚焦/网络在线事件与 `POST /__worknerve_enterprise/network-recovery` 重置退避状态，VPN 恢复后即刻重连可达数据源。
4. **首次同步静默基线（First-Sync Silent Baseline ·「历史不伪实时」）**：新成员首次基线同步落盘的存量记录统一初始化为静默已读基线（`unreadCount === 0`），杜绝将企业历史存量伪造为实时未读轰炸；仅基线建立后的真实增量变更计入未读计数，并通过 `seen_receipts` 跨 SQLite 重启持久保持。
5. **Inspector 脱敏 ED-07 异常反馈上报**：Inspector 原位提供数据异常反馈入口（`POST /__worknerve_enterprise/feedback/report`），在生成可复制摘要（`copyableSummary`）及写入 `feedback_triage` 前强制执行 `scrubSecretText`（剥离 `glpat-*`、`ghp_*`、`Bearer` 与 URL 内嵌凭据），按需联动 `KnowledgeGuard` 局部隔离受影响 `groupKey`。
6. **两步确认本机数据重置（Two-Step Local Reset）**：`POST /__worknerve_enterprise/reset-local-data` 强制校验二次确认令牌 `RESET_LOCAL_DATA`，原子清空当前主体的个人凭据、已同步业务实体、个人自定义图层、已读回执、身份绑定及 Auth-B 隔离浏览器缓存并回落至撤权 fail-closed 状态，同时**完整保留已安装的企业 Adapter 插件包**以便安全重登或换号核验。

### 7.5 影响范围与验证证据（Impact & Evidence）

- **核心代码边界**：开放契约位于 [adapter-sdk.ts](../../packages/contracts/src/adapter-sdk.ts) 与 [nextgen.ts](../../packages/contracts/src/nextgen.ts)；SQLite 仓储与内核位于 `packages/worknerve/src/domains/{adapter,integration,perception,evolution}/`；日常精简宿主与工作坊无头插件分别位于 `packages/dsh-plugin/src/backend/enterprise-runtime/` 与 `packages/dsh-plugin/src/backend/workshop-plugin/`，由 [build-dsh-plugin.mjs](../../scripts/build-dsh-plugin.mjs) 物理分包构建；认知交互约定同步归档于 [FRONTEND-DESIGN-LANGUAGE.md](../FRONTEND-DESIGN-LANGUAGE.md)。
- **自动化验证证据**：架构与依赖门禁（`pnpm check:deps`、`pnpm typecheck`、`pnpm architecture-check`、`pnpm build`）、集成回归套件（[tests/integration/](../../tests/integration/) 下的 `workshop-workspace-scope.test.mjs`、`workshop-skills.test.mjs`、`workshop-lifecycle.test.mjs`、`phase1-enterprise-capabilities.test.mjs`、`phase1-multiuser-and-recovery.test.mjs`）以及真实隔离 DSH Web 宿主端到端验证（[tests/host/](../../tests/host/) 下的 `dsh-day1-complete-e2e.mjs`、`dsh-phase1-ux-flows-e2e.mjs`）。

## 8. 逻辑架构修订：需求/本人/锚点驱动的代码与构建关联模型（2026-12-28 维护者确认）

- **状态（Status）**：Accepted（2026-12-28 维护者确认；正式修订企业级 Adapter 接入 GitLab / Jenkins 等代码与构建平台的配置与采集模型，替代早期要求在企业包内静态穷举仓库或构建任务清单的做法）。
- **企业级 Adapter 零静态项目/任务清单边界**：
  - 企业级 Adapter（`scope: 'enterprise'`）接入 GitLab / Jenkins 时，**仅配置实例 URL、认证方式与跨平台编号/关联规则，严禁要求维护强制性的静态 `projects` 或 `jobs` 清单**。
  - 业务系统专属的代码仓库集合与 Jenkins Job 前缀属于单系统垂直资产，严格归属独立按需挂载的系统级 Adapter（见 [ADR-0006](0006-system-level-adapter.md)），不混入全员共享的企业级 Adapter。
- **三条按需拉取路径（Demand-Driven Correlation）**：代码与构建证据统一通过以下三条按需路径拉取，再由多跳关系解析内核完成关联缝合：
  1. **活跃需求/任务编号检索**：按当前活跃需求或待办任务编号全实例检索代码与构建线索（如 GitLab `merge_requests?scope=all&search=REQ-xxx` 及对应提交/流水线回溯）；
  2. **个人活动作用域**：直接拉取与当前用户本人相关的代码与评审活动（如 `assigned_to_me` / `created_by_me`）；
  3. **本机工作区 `.git` Remote 与已挂载系统级 Adapter 锚点**：基于本机工作区 `.git` remote 自动识别当前仓库，并结合已挂载系统级 Adapter（[ADR-0006](0006-system-level-adapter.md)）提供的系统专属仓库集合与 Jenkins Job 前缀锚点精准拉取。
- **后续大块演进规划——企业平台受控写操作（`Connected Action`，2026-12-28 维护者确认）**：
  - 企业平台受控写操作（Connected Action，如触发构建、更新需求/待办状态、提交 MR 评论与审批）作为独立后续大块规划，与永久只读的后台同步通道（`readOnly: true`）物理分轨；
  - 统一沿用 [ADR-0006](0006-system-level-adapter.md) 环境分级硬闸门（`dev/sit`、`uat`、`prod`）与显式人工确认/审批模型；
  - 当前阶段绝不在只读同步 Adapter 内混入写操作，待第一阶段只读观察与工作坊闭环跑顺后单独设计授权。
