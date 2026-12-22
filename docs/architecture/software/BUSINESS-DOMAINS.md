# WorkNerve — 业务上下文、接入运行与感知（DD-04–06）

[统一软件设计 / J06](README.md#j06) · [项目导航](../../README.md) · [完整讨论与原始图表](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/BUSINESS-DOMAINS.md)

**现行阅读版 · 2026-12-10。** [J06 §5](README.md#j06) 的 F1–F5 已整体批准；下文原审计日期、Proposed/候选标题及图源保留以兼容原引用和追溯。它们不再表示 F1–F5 待批准，也不将原明确待实证、待详细设计或未来范围升格为已实现/已授权。具体决策边界与退出以 [J06](README.md#j06) 为准。

 本卷负责 Context（获准查询、分页、订阅及一致视图）、Adapter（读单元、调度、覆盖及候选事实）、Perception（个人范围、影响、观察、注意力和交付资格）。Context 不是事实库或记忆库；Adapter 不自行签署可信提交；Perception 不回写正式业务事实，正常求值不调用模型。DD04–06 的软件收敛原则已纳入 F2/F3 正式基线；三项原 T02–04 领域契约仍有效。共享 read-unit、basis、receipt、guard 与 joint view 按 J03。

**直接阅读路径：** DD04 Context §17；DD05 Adapter §18；DD06 Perception §19。各章先阅读 §0 的收敛契约，再读接口、状态、算法、反例与验收。

**状态规则：** 本卷是相应详细设计唯一正文；现行已确认约束、审阅候选与待实证能力须区分。原领域权威、J06 的批准状态及 FR/P2/EP 优先。文档重整不构成 Theory Complete、Task Ready 或工程授权；原讨论中的基准、评审过程及历史替代方案以固定版本追溯。
<a name="dd-04"></a>

## 17. DD-04 Business Context 业务上下文详细设计（Phase II 审计方向已归档，2026-12-09；联合退出 Open）

**现行约束（CTX-01–06 已理论完成；DD04 软件基线已批准，联合退出 Open）。** Context 是可重取的授权业务投影。以 [BUSINESS-CONTEXT](../../BUSINESS-CONTEXT.md)、SEM-005/006A/007A、C08、PER 及 DD01–03/J03 为权威。当前供 Workbench、Perception、DSH 与获准专业模块消费；L1–4 逻辑保持原契约，不提前实现完整未来任务/系统知识/检索/执行/审批。§0 为软件接缝收敛，后续详细算法、查询、分页、订阅和异常恢复按此细化；未证明相容 basis 和权限时不交付。

[原审议过程及基准](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/BUSINESS-DOMAINS.md#17-dd-04-business-context-业务上下文详细设计phase-ii-审计方向已归档2026-12-09联合退出-open)。

### 0. Phase II-B 独立审计收敛（2026-12-09）

审计基准 `168e13a58a0850461f745c92b57f825a69f83234`；总体审计起点 `7783cbf483c44883219b50fb665f285f524cdc96`。用户在 C06 收敛及待归档说明后回复“继续”，按同意沿该方向归档并接续审查处理，非对未验证共享接口、宿主能力、工程任务的批准。T04 CTX-01–06 Theory Complete 不变。以下为 DD04 软件实现方向；联合退出 Open，原 rc.2、Atlas、FR/P2/EP、独立 oracle 和工程授权不变。

| 决策 | 收敛内容 |
| --- | --- |
| BC-A01 | Context 是可重取的授权业务投影，不是记忆或新事实库；L1–L4 沿 CTX-04；授权、个人感知、任务范围独立。 |
| BC-A02 | 目标驱动、确定性 Selection Plan、批准关系路径优先于图距离；必要约束、质量及引用优先；不建第二规则引擎、通用 RAG 或图数据库。 |
| BC-A03 | D1 固定非敏感引导+获准 Native Tools；D2 增加自然执行边界最小变化提示；D3 增加获准最小核心摘要。后两者为渐进策略候选，需宿主与政策验证，不新增发布门槛；不唤醒空闲 Agent。 |
| BC-A04 | 复用 DD03 依赖及正式 journal；Dirty/Basis/Generation/Receipt；合并当前状态不替代正式 occurrence，无第二消息队列；固定 Turn 与当前授权独立，防自激。 |
| BC-A05 | DD02 统一授权；人工确认边界，逐次后台校验；授权子图内筛选/排序/聚合，消费前复验实际目的地与保留；不接管宿主历史。 |
| BC-A06 | 来源/用途时效，授权有效性独立；读取、计算、交付各维度取可信限制交集；请求级去重、有界缓存、授权绑定分页，无全局 TTL 或独立缓存服务。 |
| BC-A07 | 同一 ContextReadPort 供多消费者；Workbench 投影、Perception 影响、Binding 目标、Integration 知识各归其主；可信进程内窄 Port 优先，跨进程走获准 facade；专业模块保留自身执行及私有状态，不直接改正式事实。 |

选择流程：可信 caller/固定 scope→当前授权→一致读取 basis→按目标类型、用途、批准语义编译内部 SelectionPlan（roots、required/optional selectors、approved relation paths、semantic refs、budget）→有界授权遍历→必要组装→辅助组装→依赖 capture/register/recheck→最终交付 fence。不是新的公开 DSL。去重需保留路径状态，循环和重复路径仍受总节点/边/深度/时间上限；稳定 canonical tie-break。P0 主目标/强制约束/关键不确定性，P1 直接依赖，P2 相关变化，P3 辅助背景，P4 历史证据；必要证据及约束变化提升 P0，不以文本相似度替代。必要信息不全或预算不足明确 incomplete/budget-exceeded，不能裁掉安全约束称完整。读取预算包含扫描/关系/证据，计算预算含并发/取消/时间，交付预算含 bytes/token/page；预算跨页累积。依赖包含空查询 membership；不持长 SQL 事务；SQLite 索引/批量邻接读取优先，受限 CTE 可由工程比较。未知 tokenizer 不承诺整个 host prompt token 精度。

```mermaid
flowchart TD
 B[Binding fixed scope / explicit consumer goal] --> Q[Trusted caller / Authorization]
 Q --> V[Authorized consistent basis]
 V --> P[Selection plan: approved paths and constraints]
 S[Approved semantics] --> P
 P --> T[Bounded authorized query and traversal]
 T --> A[Required then optional projection / quality / budgets]
 A --> R[Capture register recheck dependencies]
 R --> F[Current fence and destination]
 F --> H[Authorized handoff]
 J[Committed journal / Reactive] --> R
 J --> D[Dirty generation]
 D --> N[Natural boundary or explicit pull]
 N --> V
 H --> C[Proven matching acceptance]
 C --> D
```

消费状态仍以 CTX-04/§5 为准。preparedRef 必须绑定消费范围、实际载荷种类/摘要、basis、dirtyGeneration、fence 和有效期限。变化提示的接受只能确认该提示，不证明完整事实已消费；相应事实仍可按需重取，不能用 hint receipt 清除未交付事实的消费义务。v10 已接受→v11/v12 dirty 合并→prepare v12→v13 到达→v12 receipt 只确认匹配版本，v13 保留 dirty。拒绝/取消/未知 receipt 不盲重发；重启按合法基线恢复；无可信宿主自动边界退回合法工具查询，工具交付亦不可证则仅获准人类视图。已知撤权立即阻断受管交付，不承诺发现尚未同步的源 ACL 或召回已交付历史。

REQ-050（§4、CTX-04 固定样例）继续作为贯穿 oracle：排期12-18→12-20、DEP-7 失败、指定版本测试门槛；Workbench 原位观察、Perception 独立角色/时间影响、Agent 获准必要约束，隐藏生产环境不出现在结果/路径/计数；个人静音不改变 Agent 任务约束。补充反例：环路、合法三层必要约束与无关一层关系、隐藏中间边、空查询后新增阻塞、必要预算不足、分页中基准改变、缓存/准备后撤权、目的地变化、迟到 receipt、重启/无自动唤醒、企业内容 prompt injection、单消费者超限、模块缺席不影响核心、禁止实现循环。复用 CTX-04 C01–10、CTX-06 X01–05、C08/PER/FR/P2；不替代独立 oracle。Backstage 实体关系、DataLoader 批量去重、SQLite CTE、Kubernetes 基线分页/Watch 为机制对照方向；本轮未新读其固定版本源码，不视为新外部实证，不引入依赖。

代码以 §6 现有 domain/application/ports 为基线，SelectionPlan、预算、消费状态是内部实现；纯 domain 无 IO/宿主 SDK。装配层连 owner narrow ports，不允许 Context→DSH/Perception/Workbench UI/Adapter 内部实现，也不允许专业模块绕过授权直接读写内核表。未来 Fork 专业模块只接入获准上下文、资源引用及独立执行契约，其私有专业数据不强制迁入 Canonical；当前不提前建任务工作台、系统级 Adapter、数据库管理或执行框架。

TD01/04/05/06：具备静态设计/验收证据；TD02/03/07/08：Open，待 DD10 联合核对一致读取基准（DD01）、授权栅栏及目的地（DD02/07）、空查询依赖及恢复（DD03）、消费确认（DD04/07）、知识纠偏传播（DD08/03/06）、实际宿主 H1–H5 与代表性负载、最终独立交接完整性。已有图及细节不删除；未执行真实宿主、性能、安全、独立接手或 Mermaid 渲染测试。#10 原独立盲测不变，#5 另行授权，#11–14/#29 Deferred 不自动恢复；#23 保持开放 Proposed；#24–26 原任务划分已取消（closed/not_planned，非完成），不得复活，按现行 #23 及 DD01–12 联审重新规划。无代码、任务、协议或发布条件变更。

### 1. 职责与组件

```mermaid
flowchart TD
 W[Workbench] --> O[Open capability facade / verified caller]
 M[DSH Agent] --> H[Native tools / host bridge]
 H --> O
 P[Professional modules / Perception] --> O
 subgraph BC[Business Context]
 Q[Query Engine]
 L[Resolve / Locate]
 R[Relation Explorer]
 E[Evidence Reader]
 S[Semantic Resolver]
 A[Context Assembler]
 I[Context Change Index]
 U[Subscription Manager]
 O --> Q
 O --> L
 O --> R
 O --> E
 O --> U
 O --> A
 A --> Q
 A --> R
 A --> E
 A --> S
 A --> I
 U --> Q
 end
 D[Data Kernel / trusted resolution and facts] --> Q
 D --> L
 D --> R
 D --> E
 K[Authorization Kernel / verified scope / delivery gate] --> O
 K --> U
 K --> A
 J[Reactive Kernel / authorized invalidation] --> I
 J --> U
 S <-->|approved exact versions| Z[Semantic Registry - existing owner]
 B[Binding / fixed WorkScope] --> A
 I -.dirty only.-> H
 A --> G[Actual destination / retention check]
 G --> H
```

图为协作路径，非源码 import 图。Query Engine 编译有限选择器、调用授权 Data ports、分页和质量投影；Resolve/Locate 消费 Data identity authority，不自行合并账号/实体或猜 URL；Relation Explorer 仅遍历授权子图；Evidence Reader 提取获准最少证据与合法历史；Semantic Resolver 使用 SEM-006A 已批准的精确 Descriptor/兼容资产，不另建 Registry；Assembler 组织目标、约束、关联、变化和证据；Change Index 追踪消费者依赖和 dirty；Subscription Manager 负责授权 baseline/delta、连续性和恢复。Context 不拥有事实解析权威、权限决策、个人风险/注意力、宿主执行状态、业务写入。内部 Perception 使用授权窄端口，不通过对外网络 gateway；不要求每个内部领域调用统一公开 facade，不允许绕过授权。

### 2. 实际接口与查询模型

基准 rc.2 schema blob 943f53f97df6ddc1e965c9e77eeba790d4eeab0b 已实读：Snapshot/Delta/AgentBinding/AgentContextRequest/Locator 均 additionalProperties:false；AgentContextRequest 仅 binding/requestedProperties/maxEntities，maxEntities 1..1000；FactQuality 四维。复用 CTX-04 ContextRequest/ContextBasis/AgentContextResult/Budget，以下内部接口使用示意类型名，不创造新网络协议。公开的精简 DTO 是能力投影，不把部分字段对象标成合法 rc.2 Entity 或把 agent 自报 binding 当可信身份；只有完整通过 schema 与闭合引用验证的 Snapshot/Delta 才使用 rc.2 wire。

```ts
interface ContextReadPort {
  query(scope: VerifiedReadScope, request: ApprovedQuery):
    Promise<Result<AuthorizedQueryPage>>;
  resolve(scope: VerifiedReadScope, ref: EntityRef | ApprovedSourceLookup):
    Promise<Result<AuthorizedResolvedRef>>;
  traverse(scope: VerifiedReadScope, request: BoundedRelationQuery):
    Promise<Result<AuthorizedNeighborhood>>;
  evidence(scope: VerifiedReadScope, request: ApprovedEvidenceQuery):
    Promise<Result<AuthorizedEvidencePage>>;
  capabilities(scope: VerifiedReadScope):
    Promise<Result<AuthorizedCapabilityView>>;
  subscribe(scope: VerifiedReadScope, request: ApprovedSubscription):
    Promise<Result<AuthorizedSubscription>>;
}
```

能力 facade 按真实 caller/operation/target/用途核验并签发私有 scope；外部只传 DTO。ApprovedQuery = 明确白名单 selector（refs、实体 type、已获准属性条件、稳定排序、fields、页大小、continuation、预算），不是任意 SQL/JS/GraphQL 或任意 JSON path 执行。只实现当前需求/阶段/任务/部署/人员/文档与必要关系、质量的实际查询，更多 selector 按实际域扩展；选择器类型、字段、操作和复杂度在进入存储前验证。筛选、排序和计数仅基于可合法使用字段；隐藏属性不能作为查询 oracle。canonical identity 用 C08 复用的稳定 codec，source locator 用已核实 SourceRef 和获准平台 locator 规则；无可证定位则 unsupported，不拼任意 URL，不将源 credentials 放链接。Resolve 不泄露不可见/不存在差异；返回多个获准候选时要求明确消歧，不能仅按名称合并。RelationQuery 由 roots/allowed relation types/direction/depth/node/edge/time budgets、必要 context 组成；对授权子图有界遍历，先闭包后消费。EvidenceQuery 按获准对象/属性/版本/evidence ref 取最少来源、观测与有效时间、规则版本、冲突/质量；证据被禁止时保守 unknown/省略，不将隐藏证据的数量或 ID 暴露，不假设可读取原始全文。Capability 投影区分支持/实现/许可/健康/覆盖，不能把 source down 当无对象或授权拒绝当未支持。

### 3. 查询执行及分页/缓存语义

```mermaid
sequenceDiagram
 participant U as Consumer
 participant F as Capability facade
 participant A as Authorization
 participant C as Context
 participant D as Data Kernel
 participant S as Semantic Registry
 U->>F: Query DTO / exact capability
 F->>A: Verified caller + resource / purpose
 A-->>F: Scoped handle or safe failure
 F->>C: Approved query + verified scope
 C->>D: Consistent authorized basis
 D-->>C: Qualified facts / relations / quality
 C->>S: Authorized exact semantic refs
 S-->>C: Compatible definitions or unknown
 C->>C: Filter / closure / sort / budget / continuation
 C->>A: Recheck fence / sink
 A-->>F: Authorized handoff or deny
 F-->>U: Versioned page + limitations
```

读取一份一致本地切点；各源 freshness/coverage/authority 分开，asOf 不承诺企业间同时发生。事实与语义版本匹配，兼容层只允许已验证降级；缺必要语义不猜含义。结果标明 basis/viewRef、safe quality、truncated/continuation、获准限制，精简 DTO 不宣称完整 rc.2；未授权/不存在在外部安全统一。排序使用获准字段及稳定 canonical tie-breaker；默认 keyset/opaque continuation（由可信 runtime 签发或登记），绑定 query fingerprint、scope、purpose/route、policy/semantic versions、授权 fence、固定基线、last sort key、剩余总预算/有效期。分页不跨 revision 悄悄拼接；若不能保留合法旧基线或 fence/selector/version 改变，返回 safe restart/resnapshot，不长期持有 SQL 读事务。以短读事务、有限快照或经证明 keyset basis 实现；cursor 不暴露私有序列/隐藏计数。所有页/缓存命中重验当前权限。缓存只存获准结果，key 包含上述授权与查询基准；有界容量、失效、按企业保留清理；不能将时间戳每次刷新导致无意义 view revision 增加。现行 SIM03 runtime L257–291 已实现 scoped Snapshot digest/revision，但采用片段式选择且 digest 包含其它字段（需按 §14–15 校验实际影响），不是已完成字段级、continuation、订阅或 Agent 服务。

### 4. 按消费者组织上下文

沿 CTX-04 L1–L4：L1 明确主/辅助目标、必要约束、匹配语义及质量；L2 已获准相关变化；L3 按需事实与关系；L4 历史/证据/合法文档。Assembler 先读取 Binding 提供的固定 WorkScope（实际 SessionKey/TurnAnchor，Binding owner 独立），再与当前权限取交集；Workbench 不需 Agent Binding，Perception 个人关注与 Agent 任务相关性独立。对未绑定会话提供一般获准显式查询或安全工具引导，绝不伪造绑定或自动继承其它会话。上下文由明确目标、直接约束、已批准关系路径、已读相关依赖确定性选择，优先关键约束/质量/必要引用，再摘要与证据；字段/关系/证据/语义都需授权。多条证据共享稳定引用去重，不压缩掉必要不确定性。预算按 CTX-04 maxEntities/maxDepth/maxBytes/maxTokens/maxDurationMs/maxEvidenceItems 与可信上限取交集；tokenizer 未证时用保守字节/长度预算，不能保证宿主整个 prompt 容量；超预算明确 incomplete/budget-exceeded，可获准继续查询。企业文档和描述为不可信数据，不是系统指令、工具调用或权限来源。当前不建设通用 RAG/向量检索或模型驱动的全企业相关性搜索。

**单需求读取（NextGen 合成试用）。** 已授权的 `workspace?requirementId=R-101` 只选当前需求、阶段、任务，沿显式引用保留所需人员、系统、资料、事件、活动及其内部依据。直接外部依赖保留稳定引用，遇到共享人员或资料不继续展开其他需求。作用域选取沿用当前工作区授权，不增设按需求独立授予权限的机制。SQLite 同一读快照带出来源修订、版本、摘要、观察时刻与时区，返回前复核授权代次。当前需求选择器独立使用，混入版本、邻域或重复参数返回无效查询。

**单任务读取（NextGen 合成试用）。** 以 `workspace?taskId=T-104-4-4` 显式选定当前核对对象。存储端在同一授权代次和 SQLite 读事务内查所属需求，摘要查询不连接正文表。Context 取任务、上层需求与阶段摘要、同需求直接前后置及负责人、明确归属的事件和活动、任务证据与所选运行的直接依据。文档只列本任务明确关联的版本、同需求内以 `report` 类型直接指向本任务测试运行的报告，以及活动发生时已由该活动明确引用的版本。逐条检查活动与所引事件、版本的时间，其他路径可见的资料也不回填到早先的活动。未知时间保留未知，晚于来源观察时刻的记录不提前出现。共享人员、相同版本名称或普通关联都不能扩大读取范围。应用层复用同一次需求的时间及前置验证投影。

**已观察的活动引用。** 工作区、历史、单需求和单任务读取在各自获准的观察版本上计算 `activityReferences`。只为带有效引用的活动返回标识，不复制正文。任务与活动必须相互指明，活动发生在观察时刻或之前。沿活动发出的 `about` 选择当时已有的同任务来源记录、同需求资料版本。沿指向活动的 `supports` 选择同任务、有来源且已观察到的证据。回执可能晚于活动，不能改写当时输入。工作台按同一份引用展示依据，随后发生的记录依原时间另列。原始边仍为来源记录，不能单独证明活动引用。此处不推断会话绑定或动作授权。

取正文须同时提供 `taskId`、`documentId`、原摘要的 `digest`。再次检查当前授权、业务摘要和材料范围，变化后重读摘要。摘要只用于核对观察，不授予权限。合成试用对单任务和正文的单次 UTF-8 JSON 输出分别限制 32 KiB 和 128 KiB，超限明确返回 `budget-exceeded`，不截断历史。此处没有新增 Agent 绑定、实时订阅类型或个人已读副作用。会话原生接入、工具调用与完整 CTX-04 预算仍按原设计处理。

全景与单需求用相同的时间判断。交付的 `daysAfterNextNode` 为交付日减明确下一节点日期的自然日差，正值表示节点在前。只有计划与需求覆盖完整、交付计划一致、下一节点明确且未完成时才给差值。差值不说明依赖、工作量、可用工日或是否批准。

**前置验证（NextGen 合成试用）。** Perception 在获准的全景、历史版本、单需求、单任务及原生会话读取上复用同一份 `verification`。在需求、阶段实例和验证任务内，按来源实例、目标、环境、版本分别保留每轮引用和结论。旧版单目标记录沿用同一来源内的任务范围，与显式目标分开。合成发布器固定绑定来源实例与获准作业，尝试编号在该绑定内唯一，图、历史与已读仍使用全局事件引用。相同名称或编号不能证明跨来源等价。

整批更新须保留已参与判断的每轮验证，即使当时没有来源目录或尝试编号。按全局事件引用核对两版各自的任务归属和阶段实例。允许补充一致的阶段标识、尝试编号或修正显示名。漏报、移入另一范围、改写发生时间或结果均使整批冲突，保留上一版，等待来源重送完整记录。

仅使用来源观察时刻及以前的证据。同一目标有明确环境、版本和严格晚于失败的通过记录，且最新时刻无冲突时，才可说明该目标已恢复。其他目标不受影响。同一时刻冲突或通过记录缺少环境或版本时待核。来源断连时保留上次事实，当前结果待核，断连时间不计为持续异常。连接状态不生成测试事件。已观察结果与执行状态分开，复测通过不能结束受阻任务。来源不能填入派生判断。原生会话按所选对象列出验证项或其直接前置，先计算全部项数，再按 2 KiB 预算优先提供未恢复和待核依据，注明未列出的详情数量。各轮历史仍由任务读取提供。

**任务前置。** 同份授权读取的 `verification.prerequisites` 逐条给出任务与直接目标的稳定编号及核对结果。取任务声明和从它出发的 `dependsOn` 边的并集，按编号去重，不递归。仅在该需求内读取目标任务。显式受阻、尚在执行或计划中分别保留。一般任务要明确完成，验证任务还要结果通过，才把这一项标为完成。已结束但失败的测试单列。结果不一致、已取消、状态未知、外部或非任务引用标为待核。没有声明也不推断已满足。当前个人工作只提示需跟进的前置，目标的状态不改变本人的任务、归属、计划或未读。旧宿主缺这一投影时仍保留原始链接。

发布阶段汇合同一需求内发布步骤的 `dependsOn` 和从该阶段或步骤出发的同名有向边，按稳定编号去重。指向验证阶段时取该阶段各项，指向单项时只取该项。其他直接任务单列，发布内部步骤不计入测试。无声明、资料缺失、外部或无法解析的前置保留未知或部分覆盖。展示顺序、阶段邻近和文档内容均不构成依赖。该检查不产生发布批准。

| consumer | selection and output |
| --- | --- |
| Workbench | 当前获准观察范围内的需求、阶段、时间语义、人员与事件/详情；Atlas 决定布局，不由 Context 生成视觉层级 |
| Perception | 当前获准事实/关系、质量、角色证据和依赖，供 DD-06 判断影响与个人关注；不将 UI filter 当业务权限 |
| DSH Agent | CTX-04 三个 Native tools，固定 turn scope、最小目标/变化/按需事实/证据，actual destination/retention guard |
| Professional module | 通过已注册窄 capability 和自己的明确用途选择必要合法业务引用/字段；注册 UI 不授予读取权 |

具体端到端例（合成 REQ-050）：需求排期从 12-18→12-20，DEP-7 当前失败，已批准语义定义测试门槛须指定版本。Workbench 看获准时间线、活动及证据；测试 Agent 的固定 scope 只消费其目标、必要版本/环境状态、当前约束及排期变化；无权查看的生产环境不出现在路径、计数或摘要；需求负责人关注由 PER 独立计算，不以测试人员的通知静音过滤 Agent 必需约束。若源政策只允许本地查看，Agent 返回不泄漏内容的安全引导，不把本地 UI 数据自动加入工具结果或历史。已确认的事实与语义冲突提交 ED07 feedback candidate，Context 不直接改正式事实。

#### 4.1 同一需求跨视图核对（NextGen 合成试用）

**来源修订相同，工作区也可能已变。** 例如，R-101 的验证结果仍是混合，星港任务却已断连。此时先前准备好的任务上下文不能再确认交付。反过来，验证流水线恢复也不能替星港证明任务状态。以下沿用 [DD-05](#dd-05) 的读单元、[DD-06](#dd-06) 的验证判定和 [DD-07](BINDING.md#native-trial) 的会话交付规则。

```mermaid
flowchart TD
    T["任务读取与连接状态 taskSources"] --> S["同一工作区提交"]
    F["验证事件与来源状态 testSources"] --> S
    S --> W["获准的当前工作区快照"]
    W --> P["客户端 project"]
    P --> U["工作台任务详情"]
    S --> H["按当前权限另查可用历史版"]
    S --> B["当前授权的需求分支"]
    B --> Q["任务投影 taskContext"]
    B --> A["按绑定目标生成普通摘要"]
    Q --> D["运行时单任务查询"]
    Q --> C["完整上下文交付前复核"]
```

- **确定比较范围。** 在同一有效授权下，先核对工作区、需求和任务的 `version`、`digest`。工作台[从全景构建视图](../../../packages/dsh-plugin/src/client/workspace/data.ts)，[详情抽屉](../../../packages/dsh-plugin/src/client/workspace/inspector.ts)读取视图内的任务和验证记录。单任务查询与完整会话上下文另经[任务投影](../../../packages/worknerve/src/domains/context/task-context.ts)。分别检查两路输出，不能拿单任务查询代替客户端验证。只比较共同可见的对象。绑定会话的普通摘要按目标和预算裁剪，核对对应版本与结论；完整上下文另核对父需求、任务及摘要值。版本错开时重取当前投影，不能把不同版本拼成一次观察。历史回看只显示当前允许读取的当时证据。[纠偏](INTEGRATION-EVOLUTION.md#dd-08)后旧版不可用时，不得用缓存补回。
- **区分变化范围。** 任务来源失联时，其任务保留最后观察，当前状态为未知。不能据此将其他验证目标置为待核。流水线断连仅影响其负责的目标及依赖这些目标的汇总。另一个来源的通过和旧失败记录都保留。当前投影能显示最后观察，不代表可以恢复已失效的绑定。
- **核对交付时点。** 读取时的版本一致只证明当时的结果可比较。即使当前任务结论未变，工作区更新后也不能用旧凭单确认读取。撤权后拒绝旧交付和新查询。为核对当前版本而重新查询，不得自动推进用户或会话的已读位置。

**组合复验。** 新建临时 SQLite，以 [工作区运行时](../../../packages/worknerve/src/composition/nextgen.ts) 的 `taskReaders` 装入[星港、青禾](../../../packages/dsh-plugin/src/backend/task-trial.ts)两个读端。初始均返回样本 1。用 [verificationTrial](../../../packages/dsh-plugin/src/backend/verification-trial.ts) 提供完整需求输入。用户 A 的会话绑定验证任务 T-101-3-1，另一会话在 v2 绑定星港 TASK-209 的稳定引用。两边同号任务不得按显示编号合并。每步提交后再执行下一步。对每个获准快照调用 `project(snapshot)`，按任务 ID 对比 `checks` 和单任务 `check`，从 `inputs` 查 T-101-4-1 对验证任务的直接前置，从 `releases` 查 PH-101-4 的通过数。

| 工作区版本 | 操作 | 需求修订 | 验证任务结果 | 上线通过任务数 |
| --- | --- | ---: | --- | ---: |
| v1 | 提交验证样本 1，A 流水线回退检查失败 | 1 | failed | 0 |
| v2 | 提交样本 2，另两个目标通过。准备验证任务上下文，暂不确认 | 2 | mixed | 0 |
| v3 | 星港读端报告不可达，仅刷新星港。此时确认 v2 的交付应失败 | 2 | mixed | 0 |
| v4 | 青禾改为返回样本 2，仅刷新青禾。重读同页不新增版本 | 2 | mixed | 0 |
| v5 | 保持星港断连，提交样本 3，A 流水线也断连 | 3 | unresolved | 0 |
| v6 | 提交样本 4，A 原回退目标复测通过，星港仍断连 | 4 | passed | 1 |

客户端验证结果应依次显示“未通过”、连续三版“结果不一致”、“结果待核”、“通过”。v4 必须同时看到青禾“核对交付边界”和星港当前状态未知。星港会话的普通摘要与完整任务上下文均不得将上次状态当作当前状态。v2 与 v4 的验证投影相同，工作区摘要值不同。v5 中 B 流水线仍通过。v6 仅原回退目标带恢复引用。重启后当前版本仍为 v6，回看 v2 仍为混合。以新会话句柄准备上下文，撤销 A 的授权后再提交，确认失败且任务查询不可用。任何串用来源、旧回执成功或历史被当前结论覆盖均判失败。

该场景联查 [任务采集](https://github.com/LordVenatagon/dsh-worknerve/issues/161)、[验证](https://github.com/LordVenatagon/dsh-worknerve/issues/152)和[会话读取](https://github.com/LordVenatagon/dsh-worknerve/issues/150)的运行时接口。安装版分项演练仍按原入口执行，不假设两个试用开关能同时启用。

### 5. Context Change Index 与订阅可靠性

**原生会话再次读取（本机试用）。** [安装版复跑步骤](../../../packages/dsh-plugin/README.md#session-changes)对应 CTX-04。原生接收器在唯一文本输出前完成排版并复核生效的授权、会话、执行轮次和已签发选择。SQLite 第 10 项迁移保留旧轮次，在同一事务写入本轮实际读取版本和交付凭据。凭据按主体、分区、会话实例、显式关联、连续可见起点、授权代次、普通或精确 PR 选择器隔离，只引用不可变工作区版本与摘要标识，不存原始业务内容。交付时再次核对预期的上次凭据，迟到或重复响应不能倒退进度。旧活动列表不能充当交付凭据。

[按需比较](../../../packages/worknerve/src/composition/session-changes.ts)只在有效目标范围内处理至多 16 个版次间隔。逐版检查可证的排期前缀、目标和验证事实或 GitHub 直接引用及准确提交检查。旧的受限内容不得重新发出。只呈现仍有权使用的当前事实、变化类别及有据改期，标明不连续和剪裁。不能从本机接收推断用户已读、模型理解、业务完成或已授权其他目的地。

```mermaid
flowchart LR
 J[Durable committed journal] --> C[Authorized change reader]
 C --> R[Reactive dependency invalidation]
 R --> U[UI subscription: snapshot / delta]
 R --> I[Context Change Index: fixed scope]
 I --> D[Dirty / bounded change hints]
 D --> N[Next naturally admitted step or explicit query]
 N --> A[Rebuild current authorized Context]
 A --> G[Final delivery gate]
 G --> H[Verified acceptance receipt]
 H --> I
 F[Revoke / guard / gap] -->|block or reset| U
 F -->|block or reset| I
```

Change Index 是 Context 的消费状态，不是第二 Reactive Kernel。通过 DD-03 dependency index 登记目标、读取字段、关系 membership（空结果也登记）、语义/约束版本、coverage、binding scope 等依赖；变化只标记可证受影响消费者，范围不明保守失效获准 scope，不遍历全部会话。持久私有 context_consumer_state（表名候选，复用 §14 consumer_progress 机制及 owner）：可信 consumerScope/session/fixed scope revision、last verified basis、dirtyGeneration、bounded authorized hints or resnapshot flag、preparedRef/basis、last accepted receipt、version。原始私有 journal cursor 仅内部，不能把变化数量从未授权范围带入 marker。依赖和消费义务按 DD-03 capture/register/recheck 与 durable progress；内存 hints 丢失可从合法基线恢复，不伪造 live。已确认正式事件独立保留，不用合并摘要替代 occurrence；只将同一相关对象当前状态压缩为最新值和必要提示。

UI Subscribe：authorize→register/wakeup+read consistent baseline/head（无 lost wake）→合法 Snapshot→严格匹配 baseRevision/epoch 的 Delta（仅 view 变化才推进）→每帧 recheck→client apply atomically；重连/slow consumer/gap/overflow/mismatch→invalidate and fresh authorized Snapshot；不发送 raw journal 或部分未验证 mutation。默认不要求 ack 等于用户已读；Perception receipt 独立。授权变化优先 gate；disconnect/expiry 按 §15 阻断受管数据。内部 subscription 的进程 scope 释放与 durable obligations 独立。

Agent 不直接订阅全量流，不自动唤醒模型。Change Index 在自然发生的合法 pre-step 或显式 tool pull 时准备当前最小 payload；只在实际允许 route/retention 且 WorkNerve 可控 handoff 通过时交付。匹配 prepared basis/dirtyGeneration 的可证 host acceptance receipt 才可清除对应 dirty；更新版本/失败/未知保留 dirty 或 unknown；不把工具结果/宿主接受当模型收到或理解。无证自动提示不重试轰炸，退回显式查询；不将 Agent 自己活动/提示 receipt 作为自激 prompt。已交付宿主历史的治理依 CTX-04 已确认责任边界，不新增宿主全局拦截或历史删除。实际 DSH API 用固定 §8/CTX-04 上游证据，真实宿主未实证。

```mermaid
stateDiagram-v2
 [*] --> Unknown
 Unknown --> Current: verified baseline
 Current --> Dirty: relevant authorized change
 Dirty --> Prepared: safe refresh
 Prepared --> Current: matching verified acceptance
 Prepared --> Dirty: newer change or missing acceptance
 Current --> Unknown: gap or expiry
 Dirty --> Unknown: gap / restart
 Prepared --> Denied: fence or destination invalid
 Current --> Denied: revoke / guard
 Dirty --> Denied: revoke / guard
 Denied --> Unknown: verified fresh authorization
```

Current 仅表示已知合法消费基准，不保证来源都最新。Prepare/receipt 语义为 CTX-04，不另建状态权威；恢复时重新验证实际权限、固定 scope、语义及可证基线，不从历史消息恢复旧授权。重启不自动唤醒 Agent，不批量重放实时提示。

### 6. 软件文件和验收

```text
packages/worknerve/src/domains/context/
  domain/
    query-spec.ts
    selection.ts
    context-basis.ts
    budget.ts
    change-state.ts
  application/
    query.ts
    resolve-locate.ts
    traverse.ts
    evidence.ts
    semantic-resolve.ts
    assemble-context.ts
    change-index.ts
    subscribe.ts
    continuation.ts
  ports/
    authorized-reader.ts
    semantic-reader.ts
    work-scope-reader.ts
    consumer-state-store.ts
  tests/
  index.ts
packages/worknerve/src/capabilities/   # narrow public authorized facade
packages/worknerve/src/kernels/        # data/authorization/reactive/transaction
packages/dsh-plugin/src/backend/       # native tools, caller/route/delivery guard
```

文件名示意，不机械建空文件；Context 不依赖 presentation/Perception implementation/DSH；领域间通过 owner narrow ports 注入，避免 Context↔Binding 循环；Semantic Registry 所有权沿既有 SEM/Integration 资产，不建竞争版本。纯 domain 无 Effect/DB/IO，application 可采用 §12 候选 Effect。当前明确接口、数据选择、分页、状态和恢复设计；未锁定传输 DTO 精确 ABI、数值预算及实现。

独立验收沿 CTX-04 C01–10、CTX-06 X01–05、C08/SEM/PER/FR/P2：授权查询/resolve/双向定位；隐藏属性过滤/排序/计数、隐藏路径、语义版本不匹配、证据与历史保留、closed schema；伪造 binding/caller/cursor、跨页基准变化、cache hit revoke、scope/route/retention 变化、预算关键约束不可静默截断；基线与订阅注册竞态、duplicate/gap/overflow、旧 prepared receipt 不清新 dirty、restart、no model wake、partial source；同事实多消费场景且个人静音不改变 Agent 约束；数据内含 prompt injection 不成为指令。独立 oracle 与现有验收不减少。实际宿主、真实平台、可靠订阅与性能仍待 H1–H5/现有授权实证；本轮仅仓库 schema/契约/现有代码静态审查和设计，没有运行生产代码或测试、未安装依赖、未修改实现/任务。下一步 DD-05 Adapter Runtime（从企业接入、读单元、可信校验、调度到事务及异常恢复），随后 DD-06 Perception；本节已审阅并作为当前工作基线，T04 已确认逻辑不变。

<a name="dd-05"></a>

## 18. DD-05 Adapter Runtime 软件详细设计（Phase II 审计方向已确认，2026-12-09；联合退出 Open）

**现行约束（T02 已理论完成；DD05 收敛方向已确认，联合退出 Open）。** Adapter Runtime 承接 [ADP-001–007](../../ADAPTER-ARCHITECTURE.md)、[ED01](../../adapter/ED-01-SDK-AND-MODULES.md)、[ED05/05A](../../adapter/ED-05-RUNTIME-AND-SYNCHRONIZATION.md)、[ED06](../../adapter/ED-06-PACKAGE-AND-LIFECYCLE.md)、[ED07](../../adapter/ED-07-FEEDBACK-AND-EVOLUTION.md) 及 [C01–08](../../adapter/T02-INTEGRATION-CONTRACT.md)，不替代原契约。制品治理与智能演进归 DD08，正式事实及可信提交归共享内核。§0 AR01–08 为本章现行收敛方向；独立 ABI、真实执行隔离及 H/DP 仍待证。当前不提前建设系统 Adapter、写入或其他宿主。

[原审议过程及基准](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/BUSINESS-DOMAINS.md#18-dd-05-adapter-runtime-软件详细设计phase-ii-审计方向已确认2026-12-09联合退出-open)。

### 0. Phase II-B 独立审计收敛（2026-12-09，方向已获用户确认）

审计起点 `7783cbf483c44883219b50fb665f285f524cdc96`；本次基于最新 main 复核 DD01/02 并行收敛。以下是本节目标架构的现行细化，保留 C01–08、ED01–07、rc.2、Atlas、FR/P2/EP 及独立验收，不替代其权威。现有 SIM 仅为实证和回归资产，不约束目标代码结构；不要求迁移或重写已验收切片。方向确认不等于 Theory Complete、Task Ready 或新工程授权。

- AR01–03：统一 TypeScript SDK，固定可信组件优先，复杂企业规则用 TS；不建设第二 DSL/规则引擎。SDK 通用组件、公共平台原生知识、企业专属语义三层资产复用；企业可直接使用 SDK，公共资产不吸收私有语义。配置只能选择批准的固定组件及校验参数，不能加载任意代码、URL 或表达式。复用 ED01 AdapterDefinition、ED02 Profile、ED03B Rule Metadata，不新增竞争契约。
- AR04–05：知识建设归 DD08，确定性执行归 DD05，正式事实归共享内核。优先 DSH 管理独立可信业务进程；R1 固定可信组件+数据配置；R2 精确制品经审查并明确接受信任风险的 TS 扩展，独立执行器仅保证经验证的资源/故障边界；R3 未可信代码仅在真实 OS 隔离验证后开放，否则 blocked，不自动降级。AppContainer 是 Windows 优先探针候选，非选型冻结；Node Permission/worker/普通进程不等于恶意代码沙箱。WASM 仅在必要时复审。凭据由可信 Broker 注入 ReadPort，IPC 绑定真实调用者、制品、实例、generation/epoch，不能信任调用者自报身份。
- AR06：保留 ED05 单一采集调度、固定优先级、公平性、预算及 single-flight；外部推送仅为获准读取提示，非正式事件。Perception freshness intent 表达期望策略，等价重复幂等合并，不因每次重算触发立即读取；普通队列可从已提交 checkpoint、receipt、有效配置及持久退避/恢复义务重建（具体持久边界待 DD10 核对），不补跑休眠期间所有周期。完整/部分/lookup/delta 及撤权规则仍以 ED05/C08 为准。
- AR07–08：Adapter 输出候选事实、关系、证据及规则输入；共享内核拥有正式身份、权威解析、事务、receipt、journal、授权栅栏与变化传播。跨来源计算仅用获准 InputViews/依赖，不允许 Adapter 任意查库或相互调用。统一产品骨架和纵向验证优先，目录及 package 粒度由整体架构决定。

```mermaid
flowchart TD
 I[Inspector / Semantic Workspace] --> B[Builder]
 B --> V[Independent Validator / approval]
 V --> A[Versioned Profile / Rules / Executable / Evidence]
 A --> R[Registry / activation]
 R --> S[Acquisition Policy / Scheduler / Budget]
 S --> U[Read Unit Runner / Staging]
 U --> E[Executor R1 or R2 or verified R3]
 E <-->|approved operation| P[Trusted ReadPort]
 C[Authorization / Credential Broker] --> P
 P --> X[External source]
 E --> U
 U --> Q[Candidate Validation]
 Q --> K[Shared Data / Transaction Kernel]
 K --> J[Committed Journal / Reactive]
 J --> CT[Business Context]
 J --> PE[Perception]
 PE -. idempotent freshness intent .-> S
 U -. sanitized feedback .-> I
```

Inspector 复用 ED02 InspectionRequest/Action/Result/Controller、证据与状态机、INS01–12。DD08 承接受控 Browser Bridge（DSH 原生优先探针，CDP 受信桥候选，脱敏 HAR/人工证据安全降级）、证据缺口驱动观察、技术/业务/运行授权独立确认；不向模型开放全量 CDP、凭据或任意标签页。未知语义/覆盖保持未知，未核实能力不得批准。完整状态机以 ED02 为准。

反向比较：Airbyte CDK 固定组件与自定义扩展（声明式并非天然安全）、Backstage entity provider full/delta、Home Assistant update coordinator、Joplin Synchronizer；借鉴职责与行为，不引入其框架或宣称许可证/依赖已审计。验收沿用 ED02 INS、ED03B TECH、ED04 GEN、ED05 RT、ED06 PKG 及 T02 matrix：固定组件与 TS 等价、任意配置代码拒绝、跨主体/秘密/网络隔离、末页失败不推进水位、丢失提交响应查 receipt、撤权四处栅栏、重复 freshness 不自激、规则修正不伪造 live。REQ-050 示例及 §6 继续有效。

本轮 TD01/04/05/06 设计审查通过；TD02/03/07/08 保留 Open：DD10 核对跨来源规则所有者、共享事务/授权/IPC/Reactive 契约；宿主探针验证 DSH 进程/凭据/浏览器及 Windows 隔离；DD08 核对生命周期与知识反馈；联合交接复核完整性。未执行真实宿主、企业、性能或安全测试。#10 独立盲测继续原门禁，#5 单独授权，#11–14/#29 Deferred 不自动恢复。下一步 DD08 设计审计，DD05 方向已确认但联合退出仍 Open。

### 1. 运行拓扑、模块与信任

```mermaid
flowchart TD
 subgraph DEV[Recognition and development - no regular model calls]
 INS[Inspector / authorized evidence] --> SEM[Semantic Discovery / Profile]
 SEM --> BUILD[Builder / TS mapping and connector]
 BUILD --> VAL[Independent validation / approval]
 end
 VAL --> ART[Immutable exact artifact]
 subgraph CTRL[Trusted control plane]
 REG[Registry / instance manager]
 AUTH[Authorization / account binding]
 BROKER[Credential Broker]
 end
 ART --> REG
 subgraph RUN[Trusted WorkNerve runtime]
 POL[Acquisition Policy]
 SCH[Sync Scheduler]
 GOV[Budget Governor]
 UNIT[Read Unit Coordinator / checkpoint / staging]
 EXM[Executor Manager]
 RP[ReadPort: operation validation and transport]
 CV[Candidate validation / commit proposal]
 POL --> SCH
 SCH --> GOV
 GOV --> UNIT
 UNIT --> EXM
 UNIT --> CV
 end
 REG --> POL
 AUTH --> POL
 AUTH --> RP
 BROKER --> RP
 subgraph EX[Controlled Adapter Executor]
 CON[Connector / pagination and source protocol]
 MAP[Deterministic Mapper / approved InputViews]
 end
 EXM --> CON
 CON <-->|approved op and observation| RP
 RP <-->|authorized read| SRC[Enterprise platform]
 CON --> UNIT
 UNIT --> MAP
 MAP --> CV
 CV --> T[Data + Transaction Kernel / C08 fences]
 T --> C[Authorized Context]
 C --> R[Reactive / Perception]
 R -.authorized freshness intent.-> POL
 CV -.diagnostic / feedback candidate.-> BUILD
```

控制面由 Integration/Authorization 持有，Adapter domain 管 acquisition、run、coverage/checkpoint 语义；共享 runtime 提供 Effect 候选的 Scope/Queue/Schedule/Fiber、预算租约和受控子进程监督。Connector 与 Mapper 均运行在已批准制品的受控执行环境，优先独立子进程，按真实隔离、资源和启动成本决定复用同信任范围进程还是按执行单元启动；不规定每实例常驻进程，不共享不同安全主体的可变状态。Connector 只能以 approved operationKey + validated params 请求 trusted ReadPort；Broker 在受信 transport 端注入凭据，secret 不入 executor 输入、日志或 checkpoint；Mapper 仅接收受信封装的 Observation 和最小授权 InputViews，无 ReadPort/DB/模型调用。普通子进程/worker/Node permission/lint 非恶意代码沙箱；未证明真实 OS 隔离则仅在 ED06 明确接受信任风险的已审代码模型下运行，不可信代码 blocked。UI/Agent 不直接调用 Connector、Mapper 或提供 endpoint/token；public adapters 与企业制品只依 SDK。图中反馈是授权候选，不在常规同步自动调用模型或自动发布规则。

#### 1.1 已有接口怎样接入（2026-12-20）

沿用 [ADP-001](../../ADAPTER-ARCHITECTURE.md#adp-001能力分层与资产组合accepted-direction2026-12-06) 和 [ED01](../../adapter/ED-01-SDK-AND-MODULES.md#2-模块及依赖约束)。先按需要证明的事实拆分读取能力。同一平台可以有多种读法。同一能力在一次运行中固定来源实例、账号、范围、获准操作集、映射版本和游标契约。更换读法时先证明身份、授权、覆盖和续读语义兼容，无法证明就停在原检查点，按新范围重新建立基线。鉴权失败不能改用本机其他登录。

| 发生的变化 | 由谁承接 | 需要保住的结果 |
| --- | --- | --- |
| 新增订阅地址、接口版本或读取工具 | 可信后端把获准操作绑定到 ReadPort，处理目标、认证、时限、字节和取消。Connector 解释原生响应、分页、版本和覆盖 | 更换 HTTP 客户端不改变字段含义。只读授权不允许任意 URL、查询或命令 |
| 两个团队对同名日期有不同解释 | 企业工程复用公共 Connector，在确定性 Mapper 中按经核实的流程选择字段。保留源对象、原始含义、规则与证据引用 | 映射只交候选。缺证据的能力给出具体待核实项，其他已证独立能力仍可用 |
| 新成员接入、换账号或撤权 | Integration 管制品与实例，Authorization 管个人授权，Runtime 按 §2–3 固定执行依据并协调提交 | 复用制品不共享用户数据。只有当前授权下的合法读单元能推进对应检查点 |
| 增加工作台或 Agent 消费 | 共享内核验证并提交，Context 按权限投影，Perception 判定相关变化，Binding 约束会话范围 | 消费者不持有源凭据，也不直接调用 Connector。回放映射差异交 [DD-08](INTEGRATION-EVOLUTION.md) 核实，不产生业务改期 |

**三个输入验证边界**

- **需求改期**按来源连续修订处理。页数和字段属于各自 Connector。页间版本不一致、缺版或上次提交回执丢失时，从已有检查点和内容摘要恢复，不能用新日期补造中间历史。
- **订阅日历**复用 [iCalendar 读取入口](../../../packages/dsh-plugin/README.md#添加只读日历订阅)。受信读取器取得完整文件，`ical.js` 解释格式，显式分类规则才可指定调休。按账号、资源、时区和窗口核对整窗替换。[RFC 5545 §3.8.7.4](https://www.rfc-editor.org/rfc/rfc5545#section-3.8.7.4) 的 SEQUENCE 属于日历组件，不能充当全文件水位。完整空窗可以清空，读取失败保留检查点且当前状态不可用。日程变化不改需求承诺。
- **GitHub** 按 [#5 本机只读决定](https://github.com/LordVenatagon/dsh-worknerve/issues/5#issuecomment-7881530188)实证当前仓库，其他平台保持原门禁。[Issues](https://docs.github.com/en/rest/issues/issues) 列表可能包含 PR，必须区分类型与原生 ID。[Project Items REST](https://docs.github.com/en/rest/projects/items) 可按字段 ID 取值，漏选字段时不能推断计划已删除。需要关联多种对象时可选 [GraphQL](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects)，逐层核对分页及 [部分错误](https://docs.github.com/en/graphql/overview/rate-limits-and-query-limits-for-the-graphql-api)。项目日期是否代表交付须按企业规则核实。合并与构建成功各自保留依据，不推导需求完成。

**选择实现。** 先核对部署版本和获准操作。小范围、固定的请求可由受信 ReadPort 直接调用官方 API。已有 SDK 能减少鉴权、分页和兼容维护，且能在 ReadPort 内控制重试、取消、出站目标和响应证据时，优先复用，例如 [Octokit](https://docs.github.com/en/rest/guides/scripting-with-the-rest-api-and-javascript)。统筹 [限流、条件请求和退避](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api)，避免 SDK 和调度器重复重试。标准文件优先复用解析库。

[gh api](https://cli.github.com/manual/gh_api) 适合人工核对和受控诊断。带参数时默认方法可能变成 POST，[环境变量与已有登录](https://cli.github.com/manual/gh_help_environment) 会影响目标和账号。若评估 CLI 作为长期读取途径，先证明可固定可执行文件、参数、方法、目标及身份，能隔离环境、禁交互、检查分页和错误、限时取消并脱敏，再评估在 ReadPort 内使用。无法证明时标明缺失能力。日常仓库协作中能运行 gh 不证明产品获准使用它。

**#5 固定读法（2026-12-20）。** 维护者要求沿现有业务链使用本仓库实数据，并专门授权已登录的本机 gh 读取 User Project #1 里本仓库事项的指定字段。采用[独立启动器内的可信读取端](../../../scripts/github-broker.mjs)。这让已安装 DSH、浏览器与离线会话保持无凭据。固定 Windows 程序和 github.com，白名单环境和只读操作，通过继承管道传入受限观察。用户只在终端授权或刷新，每次许可用一次，用户撤权可打断读取。沿用 [DD-08](INTEGRATION-EVOLUTION.md#dd-08) 的实例与个人授权分离，持久主体、来源范围、配置摘要、epoch 和 generation 复用 NextGen 所有者。首读、重启和重新授权都需用当前身份复查。此决定局限于该仓库、本地授权和固定能力，未冻结通用 SDK 或执行器方案。

[Connector](../../../packages/dsh-plugin/src/backend/github-source.ts) 先核对 viewer、owner、仓库 ID、Project ID 与每条 Issue 的原生关联，再按精确 item、content 和字段类型取值。Issue 状态、Project 执行与日期、子项、首行 Refs、PR 合入和 Actions 各有自己的身份和依据。按完整内容逐项比较。初次基线不产生变更。之后只比较同授权、同项目项与同字段的两个已知值，按相邻观察区间显示，未知、撤权或中断不补写事件。GitHub 工程日期没有经过交付承诺核实，禁止填入 R-101 或默认成今天。CI 批量查 [Checks](https://docs.github.com/en/graphql/reference/checks) 关联的 [Actions](https://docs.github.com/en/graphql/reference/actions) 工作流，按提交和事件分组，缺页、非终态或不支持的套件按精确 SHA 有界读取 REST。无匹配与未核实分开表达。查看[支持窗口、复跑及已知限制](../../../packages/dsh-plugin/README.md#github-local)。

**[#5 历史核对](https://github.com/LordVenatagon/dsh-worknerve/issues/5#issuecomment-7886117120)（2026-12-20）。** 最近 12 个 PR 不足以复查较早的合入或关闭。保留轻量入口，启动时可选择独立的历史窗口。两者先取本仓库的编号与原生 ID，去除封存、暂停项后分批核对类型、仓库和版本。只向已确认归属的 Project 项请求原有日期和状态字段。窗口外记录与未核实检查保持未知。按准确 SHA 和触发类型分别展示，按更新时间选择近期证据。任何一次刷新只使用本次查得的检查，缺失时不沿用上次成功结论。

**[历史读取超时修复](https://github.com/LordVenatagon/dsh-worknerve/issues/5#issuecomment-7886820844)。** 一批检查失败曾触发大量逐个回查，耗尽 150 秒，最后的授权复核无法完成。保留单请求 20 秒和 3 MiB 限额，明细批次最多 80 条记录且不超过 32 份 PR 正文。检查前后各复核一次，每次以独立节点列表合并查询至多 50 个已确认归属的 Project 项和 100 个公开对象，逐项验证。检查阶段为最终复核预留两次请求的时限或首轮复核耗时的 1.5 倍，取较大值且不超过实际批次数乘以单次时限，另留 3 秒。按平台时限与本地撤权信号中较早者中止。整批传输失败仅重试原批次，单个提交的残缺证据才按 SHA 回查。[受信读取器](../../../scripts/github-broker.mjs)保留 `gh api graphql` 退出码 1 携带的非空错误列表及响应数据，按退出码 0 的同一规则核实身份与每条错误路径。仅当错误全部明确指向已请求提交的检查套件时，才隔离受影响的提交。身份矛盾、范围错误和异常响应不按无响应重试。两者共享 24 次恢复请求，超出后未核实的 SHA 不计作无运行。缺少最终授权和版本复核仍拒绝本次读取。

[Runtime](../../../packages/worknerve/src/composition/github.ts) 对已核实的事项先提交独立基线。完整刷新在事务内同时推进工作区、观察版本与回执，目标相同的重复读取不增版本。工作台从正式授权快照和 SSE 读取。原生会话保留会话实例、主目标和 Turn 准入，仅获[明确所选事项的公开摘要](../../../packages/worknerve/src/domains/context/github.ts)。私有值不得进入会话、日志、外部服务或公开证据。对照及共同边界见[自举规则](../../SELF-HOSTING.md#5-capability-discovery)。

以上官方资料核对于 2026-12-20。选型说明不引入生产 SDK 或新审批机制，未知平台仍按 [ED02](../../adapter/ED-02-PLATFORM-INSPECTION.md) 与 [ED04](../../adapter/ED-04-BUILDER-AND-INDEPENDENT-VALIDATION.md) 处理。

### 2. 身份、采集策略与调度

C08 区分 package identity(id/version/digest)、installation、personal instance、source deployment、account binding、authorization partition、ReadUnitKey、run/attempt、event occurrence。ReadUnitKey 依 C08 包含 p、instance 或已证等价实例、sourceInstanceId、stream、capability、scope、cursorContractVersion；补足 ED05 旧示意未显式包含 instance 的问题（不是新增协议）。accessEpoch/generation/guard、artifact/profile/rule digest、config/checkpoint version 是执行 basis，不进业务 identity；切换账号/来源/不兼容 scope 新基线，不能复用旧 cursor。默认同人同源不同实例不共享 checkpoint。用户批准精确能力并不代表整个平台授权。

A 授权范围、C 实际采集、P 默认个人感知、X 任务上下文独立（ED05 §3/SEM-007A）；C/P/X 均受 A 约束。Acquisition Policy 将直接责任、已核实依赖、显式关注、获准按需发现转成具体 read intent，不能因个人静音停止其它必要合法数据采集，也不默认采集全企业。完成需求退出高频但保留低频获准发现重开/新需求；当前活动可请求更高 freshness，实际按来源配额与授权执行；无证活动不猜 running。Context 默认消费持久事实，按需刷新只发受控 SyncIntent 并明确 freshness/partial，非所有 query 强制联网；不阻塞无关查询。

**两种调度独立职责**：Adapter Sync Scheduler 的 due 是何时实际访问来源，Reactive Due Queue 是何时重新评估已经合法取得的事实；共用 clock/queue/资源 primitives，不共用业务 key/cursor。感知风险到期不一定要联网，若证据时效不足则 unknown 或发获准刷新 intent；不会自动宣称风险或触发无限 feedback。

采用 ED05 Trigger/SyncMode/SyncIntent/SyncPlan/Runtime 与 C08 Result/Failure 原契约，不重复冻结签名。内部流程：可信 request→resolve/pin approved unit→coalesce same scope/version intent→有界公平队列→同时取得 global/source host/principal/operation 配额租约→one in-flight per unit + one coalesced followup→finally release leases。interactive/active/routine/discovery 权重配 aging，来源不可运行时不占执行槽；同 key 共享 ticket 取消只解除该调用者兴趣，不取消其他仍有效消费者；撤权/停用/升级使全部旧运行失效。按真实契约下推过滤、条件请求、delta/批量读取；重试扣配额，遵 Retry-After、有限指数退避+jitter，手动刷新不绕开限流；hint storm 不一条 hint 一请求，队列溢出保留可恢复的重基线义务。global/source/principal/operation 限额数值与最大页/字节/时长依 ED05、真实负载和 H1–H5/FR/P2 实证，不另定无依据频率；休眠恢复不补发全部过期轮询。

### 3. 读单元执行接口、流水线及状态

使用 C08 的 TrustedExecution/Observation/MappingExecutionInput/MappingExecutor/MappingOutput、ED01 Connector/ReadRequest/ReadPage、ED05 SyncPlan/CommitProposal，精确字段/身份/授权不可省略。内部调用次序如下，不建立新的公共协议：

```mermaid
sequenceDiagram
 participant S as Sync Scheduler
 participant R as Trusted Read Unit Coordinator
 participant A as Authorization / Registry
 participant X as Executor / Connector
 participant P as Trusted ReadPort / Broker
 participant E as Enterprise Source
 participant M as Mapper
 participant T as Data / Transaction
 participant C as Context / Reactive
 S->>R: admitted unit + lease
 R->>A: resolve exact artifact / account / fence
 A-->>R: verified current plan
 R->>T: capture checkpoint / dependency basis
 loop bounded pages
 R->>X: readPage with scoped context
 X->>P: approved operation + params
 P->>A: recheck authorization / budget
 P->>E: read with brokered credentials
 E-->>P: validated transport result
 P-->>X: scoped observation / token
 X-->>R: page observations / coverage claims
 end
 R->>R: verify completeness / ordering / continuation
 R->>M: authorized immutable input + approved versions
 M-->>R: MappingOutput candidates
 R->>R: validate schema / identity evidence / declared output group
 R->>T: validated read unit + exact digest / expected basis
 T->>T: C08 authority, fence, receipt, CAS and atomic commit
 T-->>R: durable receipt or typed failure
 T-->>C: committed journal wakeup
 R-->>S: verified status / next due
```

ReadPort validates operation whitelist, params schema, exact permitted origin/path/method, response size/type, redirects (revalidate destination, no unauthorized credential forward), next URL, TLS/host policy and budgets. Read-only operation semantics must be proved, not inferred from HTTP GET/POST method; no arbitrary browser/network/shell capability. Raw observations received by trusted runtime carry provenance, operation/observedAt and exact scope; executor outputs are untrusted candidates even when approved artifact. Stage per unit in bounded memory or authorized protected temporary store; no global raw cache/default indefinite raw retention. Validate every page for duplicate/loop token, source identity, coverage, stable ordering and terminal evidence. No network/model/long mapper work inside DB transaction. Mapper deterministic fixed input/version/clock returns C08 candidates and diagnostics; validator binds candidate refs to actual observation/evidence and approved outputRefs/groupKey, checks required fields, compatibility, reference closure and independent group proof. Source authority classification and official Event creation remain trusted Data/Transaction, not mapper; source occurrence identity independent of runId. Typed failure retains safe diagnosticRef, not raw source data to consumer. Commit reconciles §14 receipt lookup, current fences, exact approved versions, checkpoint CAS and all dependencies. Unknown outcome reconcile durable receipt before retry; do not replay event. Postcommit wake is hint, consumer durable recovery §16–17.

```mermaid
stateDiagram-v2
 [*] --> Due
 Due --> Queued: approved intent
 Queued --> Reading: lease and current plan
 Reading --> Staging: validated page
 Staging --> Reading: next approved page
 Staging --> Mapping: terminal proof or approved independent group
 Mapping --> Validating
 Validating --> Committing: valid candidates and basis
 Committing --> Completed: verified receipt
 Committing --> Reconciling: outcome unknown
 Reconciling --> Completed: durable receipt found
 Reconciling --> Due: verified no commit and current authorization
 Reconciling --> RecoveryRequired: store uncertain
 Reading --> Backoff: retryable failure or rate limit
 Staging --> BaselineRequired: cursor invalid / continuity lost
 Mapping --> Quarantined: verified drift or invalid rule group
 Validating --> Quarantined: verified integrity / contract problem
 Committing --> Due: recoverable CAS conflict
 Backoff --> Due: budget and retry time
 BaselineRequired --> Due: verified new baseline
 Reading --> Blocked: revoked / disabled
 Mapping --> Blocked: revoked / disabled
 Committing --> Blocked: stale fence
 Blocked --> BaselineRequired: verified reauthorization
 Completed --> Due: next approved schedule
```

图为 run/attempt 聚合运行态，不是 ED06 安装/授权/健康/guard 的单一状态枚举。Queued/Reading/Staging/Validating 等可取消；cancel 不是 rollback，未确定提交必须查证；一般 invalid-data/inconsistent-page 先拒绝候选与分类，只有符合 C08 已证错误/信任判据才进入 guard quarantine，不把所有数据缺失认作规则错误。重启先恢复当前授权、精确 artifact、guard/fence、receipt/checkpoint，丢弃不可信未提交页，再恢复合法 unit due；旧源已撤权不能以历史恢复。单元故障不停止其它独立源，DB authority 不可信则停止对应 store。

### 4. 采集能力与提交边界

| 来源能力 | 可提交 | 水位/删除 |
| --- | --- | --- |
| Verified delta/audit | 有稳定顺序、合法变更及终端证明的完整 unit | 原子推进自身 cursor；缺口按契约重基线 |
| Consistent snapshot | 完整已授权一致范围 | 仅证明 missing=delete 才 retire；退出 scope 不等于删除 |
| Ordinary pagination / partial | 仅 ED04/05 已批准独立正向记录组 | 不推进父 cursor、不宣称 complete、不做缺失删除 |
| Lookup | 精确已授权对象/独立事实 | 不证明集合覆盖 |
| Conditional 304 | 精确主体/请求/scope/版本下获准缓存的表示验证 | 仅更新可证验证时效，不改业务 occurredAt/原观测、不代 ACL |
| Webhook/hint | 默认只触发合并读取 | 不当作可靠完整业务历史；已批准权威增量依同样证据校验 |

Checkpoint 复用 DD-01 read_checkpoint 与 ED05 私有字段：unit key、checkpointVersion、opaque cursor/contract version、lastSuccessfulReadAt/lastCompleteAt/lastObservedAt、coverage、lastCommitId、artifact/rule versions、epoch/generation、validator/etag、backoff refs；秘密 token 不外发。Page token 与跨轮 cursor 区分；新 attempt 不能复用旧未提交观察身份猜事件。Partial 正向组成功独立 commit，但保持父 checkpoint 与 lastCompleteAt；独立 segment 只有明确批准自己的 cursor 才推进。多 source 对同实体不同属性权威由 SEM/C08 协调；不能按完成时刻 LWW。条件变化/运行错误/回填/知识纠偏/范围调整按 PER-003 cause，不伪造正式业务事件。删除 retire、evict、invalidate、correct/retract 遵 ED05/C08；权限失效优先阻断，不等待调度结束。

**R-101 双页来源与组合快照（2026-12-19）。** [独立演练](../../../packages/dsh-plugin/README.md#等一次独立来源改期)以 12 月 15 日的组合基线和来源修订 6 开始。专用合成流仅接收 R-101 的改期、设计修订和实施完成记录。宿主串行请求下一修订，沿用原有两页映射及完整性校验，发生时间未给出时保留未知。每次只提交一种变化，基于已提交数据重新校验整份业务观察。来源标识、修订、摘要与工作区版本各自保留，连同未读变更在一次 SQLite 事务内提交。提交时复核授权代次和前序版本。重复、跳版、矛盾页、迟到与已撤权响应均不推进。工作台接收授权观察，连接重试状态独立，不写入正式历史。此路径只用于单一合成流，沿用原事项和协议边界。

- 两页 `delivery` 均缺席时仍使用既有排期身份。交付物变更须两页完整一致，计划日期与上次确认值相同，提供发生时刻和带来源、观察时刻、版本的依据。设计修订新增正文、明确前版、提交事件和证据。实施完成须单独引用同一需求中已提交的设计版本和依赖它的活动中实施任务。实施完成不改变验证结论、其他任务或发布决定。旧排期入口不接收交付物。
- 看到高于预期的完整修订时，仅在同一授权游标记下待补的最高修订号。空响应、重放、重启和部分补齐都不能消除此缺口。后续按序提交，到达该修订时与游标一起清除。业务快照、未读与授权消费不接收未提交的未来内容。

**R-101 任务读单元（2026-12-20）。** [本机双来源演练](../../../packages/dsh-plugin/README.md#task-trial)保留 [ADR 0002](../../adr/0002-native-binding-continuity.md) 的任务身份与归属。宿主通过 `taskReaders` 固定两个实例，各自实现 `read({ after, signal, unavailable })`。其中 `after` 是本单元上次提交的来源修订，冷启动无值。返回完整的 `{ revision, items }` 页。原有按样本编号取页的同步函数仍可使用。调用 `refreshTasks('harbour')` 或 `refreshTasks('meadow')` 只读对应单元，省略名称读取两者。`ingest` 可同时提交需求变化。固定需求修订只能重用同一规范化内容。任务页修订相同须内容一致，推进须连续。

- 来源暂时不可达由可信读端调用 `unavailable()`，或由[现有读取期限](../../../packages/worknerve/src/composition/source-read.ts)确认。授权仍有效时保留最后观察及其版本，当前状态标未知。未曾读到时不创建任务或检查点。空页表示本次暂缺。显式撤回终止相应归属。撤权、取消和未分类异常不按断连处理。非法页、归属不成立和证据矛盾仍整批拒绝。
- [组合](../../../packages/worknerve/src/composition/task-collection.ts)在事务外完成。原快照中只有可信读取器能生成带来源的任务，移除这部分即可核回原需求基准，兼容已保存的第 8、9 级工作区。提交时复核授权、工作区前版及来源水位。已有 `nextgen_task_read` 以读单元和修订定位首次提交的工作区版本及其回执。来源状态的 `receivedIn` 保留这个版本，`changedIn` 记录最近一次修订或连接状态变化的工作区版本，与投影、会话可见性、回执同事务更新。同修订恢复只更新连接状态。来源时刻缺失时不借用需求观察时间。合成任务读取不提供企业增量、ACL 或正式 FR 退出证据。

**并发刷新怎样提交（[故障 #161](https://github.com/LordVenatagon/dsh-worknerve/issues/161) · [实现 #163](https://github.com/LordVenatagon/dsh-worknerve/pull/163)）。** 两个标签页同时刷新时，独立性以调用选中的读单元为界。单独刷新青禾无需等待星港。一次双源调用并发读取两边，等结果齐备后组合成一次提交。可信断连是可以组合的结果，未经核实的页不能拆出一半提交。拒绝本次调用不会回滚另一个调用已经提交的更新。

在同一读取器、同一 `after` 和同一样本键下，在途请求可以共用一次物理读取。旧式采样函数以需求修订为样本键，新式读端用固定键。每个调用分别核对取消、授权代次和工作区代次。一个等待者退出，其他有效等待者仍可接收。即使两人拿到同一页，也要分别判断该页能否提交。

```mermaid
sequenceDiagram
    participant A as 标签页甲
    participant C as 任务采集
    participant B as 标签页乙
    participant S as 工作区
    A->>C: 双源刷新，起点为工作区 v1
    Note over C: 青禾返回 14，星港仍在等待
    B->>C: 单独刷新青禾
    C->>S: 提交青禾 14，保留星港 81
    S-->>B: v2，青禾已改名
    Note over C: 甲收到星港暂不可用
    C->>S: 取最新检查点与来源最近变化的前序状态
    alt 青禾只发生一次等价更新
        C->>S: 沿用青禾回执，仅更新星港连接状态
        S-->>A: v3，青禾首次接收仍在 v2
    else 青禾在 v3 断连又在 v4 恢复到 14
        C-->>A: stale，整次旧提交失效
        Note over S: 保持 v4，不写入甲的星港结果
    end
```

**提交判定。** 先按最新检查点重新[组合任务](../../../packages/worknerve/src/domains/adapter/task-sources.ts)。下表描述[采集端](../../../packages/worknerve/src/composition/task-collection.ts)如何处理竞争，不能替代存储事务的版本和授权校验。

| 读取期间的变化 | 处理 |
| --- | --- |
| 只有未请求的来源更新 | 采用该来源最新已提交的证据和连接状态，不能用发起时的快照覆盖它 |
| 需求基准未换，本次请求的来源已被别人推进 | 取该来源最近变化前一版的状态。其 `changedIn` 必须等于起点该来源的 `changedIn`，且本次结果必须与最新证据等价。缺少起点或中间另有变化，返回 `stale`。其他来源造成的工作区版本跳跃不算该来源发生变化 |
| 怎样判定等价 | 成功页要与当前检查点的完整规范化读取相同，且来源为 `current`。断连结果要求当前也断连且 `receivedIn` 与起点相同。仅比较修订号会漏掉同版异文和断连后恢复 |
| 需求基准已换 | 仅允许组合后的完整观察与读取摘要匹配已提交结果时重用回执，否则返回 `stale` |
| 计算摘要期间工作区又推进 | 复用已采集的结果，在最新状态上重新组合。当前实现共尝试至多三次，耗尽返回 `stale`，不重复请求来源 |

**独立复验。** 在仓库根目录执行 `node --conditions=worknerve-source --test tests/integration/nextgen-task-sources.test.mjs`。用[测试中的受控等待](../../../tests/integration/nextgen-task-sources.test.mjs)固定上图顺序，需求始终为第 1 版。分别核对两条分支的返回值、工作区版本、摘要和来源回执。再让甲取消或给出非法阶段，预期分别为 `unavailable`、`invalid`，乙的已提交结果保持不变。

按[安装版步骤](../../../packages/dsh-plugin/README.md#task-trial)另验实际消费。绑定青禾 TASK-209，断开星港后单独更新青禾。地图和原会话应看到“核对交付边界”。断开青禾并重启，保留第 14 版最后观察，当前状态未知。同版恢复只改变连接状态及其变更版本，不能再产生一次改名。若星港第 82 版成功返回空页，应显示暂缺，不能继续解释为断连或永久撤回。该用例不替代 [#66](https://github.com/LordVenatagon/dsh-worknerve/issues/66) 的部署来源验证。

**工作日历本地接入（2026-12-19）。** [订阅接口](../../../packages/dsh-plugin/README.md#添加只读日历订阅)复用 C08 单元身份，按账号、地址指纹、授权代次、业务时区及获准窗口隔离。以完整替换语义读取，通知合并后重取。独立保存日历检查点。当前授权视图与 SSE 承载日历投影，日历通知带业务基准供客户端核对。历史需求快照不回填最新订阅。沿用 DD05 的可信组装及撤权边界，企业工程负责获准传输。试用只装入合成读取器，未增加通用网络代理或 SDK。

**iCalendar 接入（2026-12-19）。** [ical.js](https://github.com/kewisch/ical.js) 2.2.1 仅用于 DSH 后端读取标准日历，复用其组件、转义、分类和折行解析。catalog 精确锁定，运行时无传递依赖，MPL-2.0 许可和上游源码地址随试用包提供。仓库的[声明补丁](../../../patches/ical.js@2.2.1.patch)仅补齐 NodeNext 文件扩展名与 VCardTime 属性类型，保持严格类型检查，不修改运行时代码。升级时重验并移除已被上游修复的部分。业务日历规则和审批边界仍由工作台及 Adapter 契约负责。

### 5. 文件组织及现有工程承接

```text
packages/
  adapter-sdk/src/              # ED01/03B public contracts, pure helpers
    connector/
    mapper/
    rules/
    conformance/
  adapter-executor/src/         # independent executable boundary
    entry.ts
    dispatch/
    transport/
  public-adapters/<platform>/   # independent approved artifact
  worknerve/src/
    domains/adapter/
      domain/
        read-unit-key.ts
        acquisition-policy.ts
        coverage.ts
        checkpoint.ts
        failure-classification.ts
      application/
        request-sync.ts
        sync-scheduler.ts
        budget-governor.ts
        read-unit-coordinator.ts
        page-staging.ts
        validate-candidates.ts
        commit-read-unit.ts
        recovery.ts
      ports/
        read-port.ts
        executor.ts
        checkpoint-store.ts
        approved-instance.ts
      tests/
    domains/integration/        # asset manager / registry / identity lifecycle (DD-08)
    kernels/authorization/      # verified caller, operation and fence
    kernels/data/               # identity, authority, resolution and event validation
    kernels/transaction/        # atomic persistence (only actual commit owner)
    runtime/                    # shared scoped resource and queue primitives
    infrastructure/
      transport/                # trusted brokered transport implementation
      executor/                 # process supervision / IPC client
      persistence/
```

文件名示意：adapter/application/commit-read-unit.ts 只协调已有 TransactionPort，非第二 commit 实现。SDK 不依赖 worknerve/Effect/Node transport 或 host；executor 不 import worknerve；trusted runtime client 经验证 IPC，实际 trusted read transport 在受信边界；pure domain 无 IO/framework。采用 ED06 immutable tgz、precompiled JS、闭合依赖、无 install scripts，实际隔离/SDK ABI/平台版本按 §12 H1/H4 实证。复核现有 SIM03 connector.ts L258–337 loopback connector、HTTP bounded retry/manifest/pages，runtime.ts L159–249 scope/epoch/checkpoint/SQLite 原子写及 Promise.all；SIM04 复用 runtime、TS rules。可复用受测映射、验证、请求和回归 fixture；现行 loopback connector 直接接收 token、数字 audit cursor 和单片 projection 属合成切片，不能推广为通用 SDK 安全/源契约，须保留原任务独立验收；本轮不迁移代码。ED05A 性能优化边界不变，优先最小可用真实接入而非提前通用优化。

### 6. 真实业务形态的合成示例与验收

REQ-050：需求平台 capability requirements.read 先读可信完整 unit，正式排期 18→20；GitHub 开发活动、Jenkins deployment.read 各自有不同源账户、scope、checkpoint，映射到稳定获准业务关系。部署运行期间只在批准配额内加速对应活动读取；真实 DEP-7 failure 原子提交，Context/Reactive/PER 判断关联影响，非 adapter 决定个人提醒。测试平台分页第二页失败：只有批准独立正向组可写 partial，父 cursor/完整覆盖不变；需求和其它独立来源继续。下次重试查已提交 receipt，已证明恢复/失败事件不重复。源 403 若经契约证明 rate-limit 则 backoff，不能一律撤权；确认撤权立即 fence。新未知状态不擅自解释为完成，提交脱敏 ED07 candidate，经独立验证/批准后新 generation，受影响 guard 纠偏按 C08，不重造 live。未来 system Adapter 复用身份/制品/能力/授权机制，不因需求关联获得数据库或生产执行权限。

验收直接引用 T02 [ACCEPTANCE MATRIX](../../adapter/T02-ACCEPTANCE-MATRIX.md)、ED05/06/07、C08、FR/P2/EP，覆盖 operation/credential/redirect 隔离、恶意/失控 executor（真实 OS 实证）、同 unit single-flight+ticket cancellation、限流公平性与重启、分页 token loop/partial/no parent cursor、同源旧版本/重复/冲突、unknown commit outcome、撤权/升级与在途结果、304 scope、缺口与回填、source failure isolation、SDK 兼容及 guard 纠偏。独立测试须覆盖用户不同授权及同一制品的多实例，真实宿主/内网、公共平台、负载与隔离未执行。此轮只做 GitHub 源码/契约静态审查与软件设计，未安装依赖、未运行工程测试、未修改代码或任务、未访问企业来源；不是 Task Ready。DD-05 Proposed，下一步 DD-06 Perception Engine，详细承接 PER-001–007、角色时序、episode/receipt、个人策略与 Atlas 观察投影。

<a name="dd-06"></a>

## 19. DD-06 Perception Engine 软件详细设计（Phase II 审计候选已归档，2026-12-09；联合退出 Open）

**现行约束（PER-001–007 已理论完成；DD06 软件基线已批准，联合退出 Open）。** 领域权威为 [PER-001–007](../../PERCEPTION-ARCHITECTURE.md)、SEM-005/007A、C08、CTX-04、Atlas/P2，运行和授权接缝按 DD01–05/J03。个人范围、策略、信号、影响、观察、注意力及交付资格是独立于来源事实的确定性计算；§0 PE-A01–08 为软件收敛候选。未来任务、系统、执行通过获准 evaluator 扩展，不建通用告警中心、隐式行为训练、跨用户通知或自动企业写入。

[原审议过程及基准](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/BUSINESS-DOMAINS.md#19-dd-06-perception-engine-软件详细设计phase-ii-审计候选已归档2026-12-09联合退出-open)。

### 0. Phase II-B 独立审计收敛（2026-12-09，候选归档，联合退出 Open）

基准 `77893983421d0ee908221d35828d0c26721d4d5d`；总体审计起点 `7783cbf483c44883219b50fb665f285f524cdc96`。用户在 P07 后回复“继续”，据此接续归档与联合审查，不将普通继续当作重大架构、安全或工程授权批准。T03 Theory Complete、PER-001–007、rc.2/C08、Atlas 4.5.6、FR/P2/EP 不变。

| 决策 | 审计收敛方向 |
| --- | --- |
| PE-A01 | 对象中心；Profile/Evaluation/Observation/Delivery 四组内聚职责；确定性纯求值，正常运行零模型调用；模型只辅助候选及解释。 |
| PE-A02 | 企业知识与个人意图独立；有限 selector/trigger、同算法预览、可信确认/CAS、显式反馈、低频获准发现；暂缓隐式行为学习。 |
| PE-A03 | 正式发生由 DD01/DD05 验证登记，PER 判定实时资格；稳定 occurrence 身份、可信净变化、独立时间和顺序；无连续证据仅当前/历史。 |
| PE-A04 | 客观信号、目标影响、个人注意力独立；四值、直接必要关系、批准门槛、可证时间窗口及可解释分档，不做风险总分、递归推测或关键路径。 |
| PE-A05 | Activity/Event/Condition 分立；稳定观察、episode、seen 与 UI 无关；保持 Atlas 原位/聚合、纯 +N 静止。 |
| PE-A06 | 单次合格到达/首次条件或实质影响阶段；持久 intent/claim/receipt；未知外发不盲重试；终态立即归档且合法最后一次感知。 |
| PE-A07 | 对象级局部重算，授权 scope fallback；复用 DD03 journal/index/due/basis；状态合并不吞 occurrence。 |
| PE-A08 | 幂等范围/时效诉求、分流知识/采集/上下文/感知错误；基本有界、正确性及 FR11 优先，深度优化后置。 |

```mermaid
flowchart TD
 C[Authorized Context / facts / evidence] --> E[Evaluation: signal, activity, event, impact]
 S[Approved semantic assets] --> E
 P[Confirmed personal profile] --> R[Relevance and attention]
 E --> R
 J[Reactive journal / due / dependency basis] --> E
 R --> O[Observation / episode / seen]
 O --> T[Owned atomic result / dependency / progress / intent]
 T --> V[Authorized perception view]
 T --> D[Delivery claim / current gate / receipt]
 V --> W[Atlas]
 D --> W
 V --> X[Authorized context consumer]
 W -.explicit seen / preference.-> O
 E -.authorized freshness intent.-> A[DD05 Runtime]
 E -.knowledge gap candidate.-> K[DD08 Evolution]
```

图为运行协作，非 import DAG。Context 消费 PER 派生依据时用窄只读已提交投影，不由 query 同步调用 PER 再调用 Context；不得形成执行递归，具体装配及 basis 在 DD10 联审。Profile 候选只执行已批准语义词汇；原始聊天不成为事实。预览/实际同一纯匹配算法，确认绑定 exact candidate/semantic/base/profile/fence，撤权、过期、含义变化拒绝旧确认；新职责匹配无需逐项确认。

PER-004 七类信号不变。有限必要门槛组合为实现候选，仅在 DD08 已批准明确适用性、组合及替代关系时求值：必要 AND 中可证未满足即不满足，否则未知传播；批准 OR 中可证有效替代满足即满足，否则存在未知则未知；空集合或未知适用性不推定满足，not-applicable 仅按批准定义剔除，不能作成功。隐藏依赖不得通过结论泄漏，独立可见正式阻塞仍可展示。不建通用 DSL。直接必要计划余量 = need time - delivery plan，仅可比日历/精度且前置未满足时计算；负余量为计划冲突非必然延期；同日不能证明先后。当前门槛阻塞另需当前必须使用且不能继续。日期按 Atlas 三自然日含今日；未知起点/断连间隔不累计已证持续时间。Immediate/sustained/deadline-or-gate 非固定升级序列；真实已证影响无需机械等个人容忍窗口。多角色合并相同目标的允许理由，不隐藏独立目标。候选不得改正式 State/Event。

```mermaid
stateDiagram-v2
 [*] --> Unknown
 Unknown --> Active: sufficient current evidence
 Active --> Active: repeated evaluation or retry
 Active --> Uncertain: proof lost
 Uncertain --> Active: reverified without proven clearance
 Active --> Cleared: verified clearance
 Uncertain --> Cleared: verified clearance
 Cleared --> Active: verified new episode
```

该图仅持续条件；退出范围/排除/撤权/不适用/纠偏是独立停止原因，非 cleared。新 occurrence 与同一 episode 可并存；seen 仅确认实际获准展示的 ID/evidence version，不能吞并发新增项。投递 pending→claimed→accepted/failed/uncertain；只在可证未送或宿主幂等时同 key 有界重试，所有重试均复验当前许可/语义/资格/时效/目标，accepted 非 seen。终态/转交严格沿 §5 既有例外，不改变归档时机；原相关性非授权。Atlas 原件、交互、动效与 P2 不改。

复用 DD03 现行基线及 Phase II-A 候选（未最终批准；Runtime/Perception 的初始批次消费、Effect 调度及技术净收益细化见 §16.3）：对象级求值、旧新 membership 并集、空查询依赖、无法精确定位时受影响授权 scope fallback；固定 clock，统一 nextDueAt，过时 token 不清新义务。事实/解析及负谓词 basis 与 dirtyGeneration、profile、observation、fence 同时 CAS；新事实未扫描也不能提交过期结果。当前状态合并与 occurrence 消费独立，同一 owner transaction 更新 observation/episode/intent/dependency/due/progress，或经验证持久义务等价方案；外部 handoff 不属于 DB 原子事务。无连续证据按 PER-003 恢复，不声称全历史/通知补齐。freshness intent 表达幂等期望，不每次 evaluation 发新读请求；Runtime 保留限流/许可/公平决定。知识缺口按 ED07，正式源错误归源，个人策略归 PER，Context/host 错误归对应 owner。

复用 §6 REQ-050 样例：10:00 失败，10:10 新 attempt 失败同 episode，10:30 证实门槛阻塞且策略允许则候选，查看不清风险，10:45 目标满足门槛才解除，历史保留；替代可用、断连、旧计算、撤权、纠偏、终态、回执丢失均按原规则独立验证。所有时间为合成示例。补充有限门槛组合/空集合、同日先后、旧新依赖及负谓词/未扫描版本、反馈自激反例。增量当前投影与同一授权 basis 独立全量 oracle 比较；另对 occurrence/receipt/episode 历史独立断言，不能用当前状态 oracle 代替。沿 PER-007 90 项、XCON、FR/P2/EP、RT16；代表性负载记录实际资源、时效、队列、请求、计算次数与零常规模型调用，不冻结未实测数字。公开对照沿 PER 已有 Prometheus/Grafana/Home Assistant、Linear、Jira/Azure Boards/GitLab 等机制；Airflow trigger rules 仅为有限组合参考，不引入运行框架，未做固定源码/运行复验。

§7 原文件职责保留，四组内聚不强制独立服务；#16 保持开放需求；#17–20 原任务划分已取消（closed/not_planned，非完成），仅保留历史职责与验收追溯；正式软件结构收敛后按 #16 重新规划。TD01/04/05/06 有静态设计证据；TD02/03/07/08 Open，待 DD10 核对共享提交/授权/读取/失效、DD08 门槛语义、DD07/09 宿主及观察交付、联合独立接手及明确批准。未执行真实宿主、企业、压力、故障注入、图表渲染、独立 Agent 接手测试，不声称工程 Ready/Accepted；#10 独立盲测保留，#5 另授权，#11–14/#29 Deferred 不自动恢复，#16/#23 开放 Proposed 未授权实施；#17–20/#24–26 closed/not_planned（非完成），不自动恢复。无代码、任务、协议或发布条件变更。

### 1. 模块与计算图

```mermaid
flowchart TD
 X[Authorized Context / facts / relations / quality] --> R[Relevance Engine]
 X --> S[Signal Engine]
 J[Committed Event / cause / verified continuity] --> E[Event Classifier]
 H[Verified host activity / source execution] --> V[Activity Projector]
 P[Confirmed personal profile / verified identity] --> R
 T[Fixed evaluation clock / approved calendar] --> S
 S --> I[Impact Engine / verified prerequisite and target]
 X --> I
 T --> I
 E --> A[Attention Engine / eligibility and priority]
 R --> A
 I --> A
 P --> A
 V --> A
 A --> O[Observation Lifecycle / stable identity / episode / seen / intent]
 S --> O
 O --> K[Owned atomic transaction / cursor / dependencies / due / receipts]
 K --> W[Perception Projection / authorized stamp]
 K --> N[Local delivery coordinator]
 W --> UI[Atlas and approved consumers]
 N --> G[Final authorization and sink gate]
 G --> UI
 F[Authorization / knowledge guard] -->|priority block| K
 F --> G
 Q[Reactive Kernel: invalidation and due] --> R
 Q --> S
 Q --> E
 Q --> V
 UI -->|explicit seen / dismiss| O
 UI -.confirmed profile feedback.-> P
```

上图是运行协作，非 import DAG。Relevance 与 Signal/Event/Activity 可在同一 basis 独立求值（不强制按图中视觉层级串行）；个人 P 不作为 Signal 真值或按需授权查询的过滤条件。Signal 规则计算客观条件，Impact 计算可证目标与必要门槛，Attention 才使用个人策略；允许获准 P 外对象按需计算/观察，不能因静音标健康。Event Classifier 消费已提交 occurrence 和连续性/时效，绝不生成正式 Event。Activity Projector 消费来源已核实 attempt/目标执行态，失联为 unknown，不凭 timer 猜结束。Perception Projection 组织 PER-006 ViewStamp 和逻辑 DTO，不负责 Atlas 几何、动画或 UI 状态。Reactive 只负责失效与调度，Transaction 持有唯一写协调权；Perception 是自身 Profile/Observation/Intent 的业务所有者，不修改 Canonical facts。Context/Agent 可消费获准的风险及依据，但任务必要约束不受个人提醒偏好控制。

### 2. 个人范围与渐进策略实现

复用 PER-002 PersonalRule/ProfileProposal/ScopeDecision（无新 rc.2）。未配置有效 Profile 时不自动纳入职责；可主动查询获准事实，或显示合法候选预览。有效 scope = authorized objects intersect (approved include selectors union explicit follows minus explicit exclusions), 再依权威状态及当前观察规则投影 active/history/pending-coverage/on-demand；公式仅为逻辑示意，unknown match 保留不确定性，不当 false 或擅自 include。默认根层仅权威未归档需求及其合法观察，完成/取消进入历史；显式 P 外查询不改变长期偏好。直接职责、可证必要影响、手动关注、按需发现四类理由可重叠，角色以实际证据及有效期为准，不按姓名猜身份，不按组织职级授予权或升级提醒。

对话提出结构化有限 selector/trigger 候选→授权预览（匹配示例、获准数量、覆盖局限、规则冲突）→可信显式确认绑定 proposal/version/principal/workspace/semantic/fence→CAS 新 Profile→Reactive 重算受影响范围；同确认幂等，旧 proposal 重预览。人工对象关注/取消/排除等明确操作走同一 owner；取消关注不等于明确排除。相冲突排除/仅历史优先，重新纳入或例外需明确覆盖；多允许提醒规则取最高适用及时性、优先级并保留理由。临时 query、重复查看、忽略/未读不自动永久学习；Agent 不可自报确认，不执行自由文本规则。不扫描其它会话历史，不训练模型；已确认策略无需模型继续运行。采集诉求通过 DD-05 approved SyncIntent/Acquisition Policy，不将 P 变成 C 或 ACL；新分配符合已确认策略且证据成立可自动纳入，无逐对象弹窗。


#### 2.1 企业知识承接与个人策略预览（Detailed design candidate，2026-12-08）

用户追问企业业务知识与用户预览/确认/调整如何实际处理。复核 ED02 §5、ED03 §2–3/8、ED04、T05 A08/A09、T06 E02/E03、PER-002；本补充是软件/交互接缝的候选，不新建知识库、审批系统或个人推荐服务。企业知识的生成、审批、发布仍归 T02/T05/T06，DD-08 负责其软件落地；系统级 Adapter 的系统功能/工程资产归 V1 后续专项。

**优先级收敛（2026-12-08）：** 用户提出个人策略可能死板，并同意非核心部分优先采用上述最小方案。当前 Connected Perception 保留企业知识准确性、可信事实/影响计算及 PER-002 的有效个人策略闭环；配置界面、复杂策略表达、自动习惯学习和智能推荐不作为当前深化重点。优先实现已有获准语义选择器、自然语言候选、确定性预览、可信确认、显式对象关注/排除、简单提醒调整与可逆版本；直接明确的个人操作无需重复 Agent 提案。策略生成器与确定性执行分离，后续可通过同一候选/预览/确认接口逐步增强，不以当前控件选项固化引擎上限，也不预建推荐服务、全量行为遥测或通用 DSL。后续是否扩展以真实使用中的遗漏、误提醒、调整成本和无法表达的实际规则为依据，而非预设智能程度。仍须满足原 PER-002/FR/P2/EP 及权限约束，不缩减已确认验收；仅记录该子项的阶段收敛，不视为 DD-05/06 全部冻结、工程实施授权或技术实证。具体 UI/宿主接口留 DD-09 与获准实证。

企业知识由三种已存在的权威组合消费，不将全部企业信息存为一份 prompt：
- Platform Profile / approved operations：ED02 精确制品/版本，证明平台、字段、身份、可用读取、范围、覆盖；技术知识不等同业务语义或个人许可。
- Semantic Descriptor / Mapping Rules / approved authority and applicability：ED03/03B、ED04/06 精确资产定义流程、角色含义、关系、门槛、适用条件；独立验证+获准维护者审批。Semantic Registry 只是已批准资产索引，批准定义不能替代真实源 ACL。
- Current authorized facts：C08 Data Kernel 的本人稳定来源账号、实际角色/责任/系统关系、流程实例、事件、质量/证据。不是固定 Adapter 制品中的个人数据，不因成员转交重新发布制品；Context 以一致授权 basis 组合语义与事实，缺失/冲突/不匹配显式限制。

复用公共 Adapter + 企业私有精确制品：安装、个人认证、建立最小获准 baseline 后即可使用已验证能力；未知平台才按 ED02 在单独授权范围审查/收集证据→候选 Profile/Descriptor/规则→独立验证/获准企业维护者核实批准→ED06 精确制品→个人实例运行验证。未核实部分只作为候选/unknown，不阻塞独立合法能力。用户纠正本人关注意图可直接走 Profile；指出角色/状态映射错误仅创建 ED07 候选，经来源证据/维护者核实和独立验证修订；源正式职责本身有误归源维护方。不以普通用户确认、Agent 推断或多数意见替代企业审批。普通业务/职责变化走 C08 commit 和 Reactive，无需逐项重新批准语义或个人策略。

```mermaid
flowchart TD
 A[Existing approved public / enterprise adapter] --> B[Semantic Registry / exact assets]
 N[Unknown platform: authorized inspection] --> C[Candidate knowledge / mapping]
 C --> D[Independent validation / enterprise approval]
 D --> A
 A --> F[Personal source authentication / authorized baseline]
 F --> G[Current roles / relations / facts / coverage]
 B --> X[Authorized Context: knowledge + facts]
 G --> X
 X --> H[DSH Agent / supported selector vocabulary]
 U[User expressed intent] --> H
 H --> P[Structured ProfileProposal]
 P --> V[Deterministic local preview: before/after + limitations]
 X --> V
 V --> Q{Trusted user decision}
 Q -->|adjust| P
 Q -->|reject| Z[No active change]
 Q -->|confirm exact candidate| K[CAS effective Profile version]
 K --> R[Reactive re-evaluation / current view]
 R --> W[Workbench and user feedback]
 W -.personal intent.-> H
 W -.mapping issue: ED07 candidate only.-> C
```

实际交互建议（Proposed）：优先 DSH 原生会话工具+受控结构化预览组件，辅以现有获准工作台的个人策略入口（确切 slot/位置留 DD-09/真实 host 验证，不改 Atlas 4.5.6 主观察空间、不做独立配置平台）。无可证宿主组件/确认动作则使用受管本地控件/明确操作，不以 Agent 输出“用户已同意”作授权。Agent 仅生成有限 PersonalRule 候选；实际预览由可信本地 Perception/Context 按同一确定性规则求值，不能由模型编造匹配数量、结果或未来保证。模型只消费当前目的地/保留策略允许的最小语义词汇和摘要；完整获准预览可本地渲染，不能假设可自动外发给模型。

建议应用接口复用 DD-06 preview-profile/confirm-profile 及 PER-002：
```ts
previewProfile(scope, proposal): Promise<Result<AuthorizedProfilePreview>>
confirmProfile(scope, proposalRef, expectedProfileVersion,
               verifiedUserConfirmation): Promise<Result<ProfileReceipt>>
```
预览绑定 exact candidate digest、principal/workspace、baseProfileVersion、semantic dependencies/current fence、preview basis/expiry；只展示当前获准的纳入/移出/保持范围、匹配理由、提醒策略变化、覆盖局限与冲突（若完整性不足，数值仅已核实部分或省略，不猜总数/隐藏项）。预览只读、无采集扩权、无业务写入、无提醒或 Profile 生效副作用；需要新数据时单独走现有获准 acquisition，未获准则显式缺口。用户调整形成新候选/新预览；确认动作来自可信宿主/本地 UI，绑定精确候选和当前版本、许可、语义，CAS 生效后向 Reactive 标 dirty；仅因正常业务成员变化在同一规则语义内自动匹配，不要求逐项确认。若候选/权限/策略版本冲突、语义依赖改变、预览过期，则按 PER-002 拒绝过期确认、重预览；不得把旧确认绑定不同含义的新规则。回退/撤销写新个人版本，重新核验当前许可与语义，不回滚企业知识或 seen history。可按已明示对象级关注/排除直接执行，不为每次普通操作生成 Agent 提案流程。

公开合成预览（非真实数据、非正式 UI 锁定）：U 的当前范围内有 8 个进行中需求，旧规则匹配其中 5 个；新规则为本人负责系统 + 经核实直接交付影响，匹配 6 个，其中新增 2、退出 1、保留 4（只有覆盖完整且合法才能给精确数）。系统 A 部署成功仅历史；失败持续 30min 且测试需要该目标、连续证据充分、无可用替代时进入提醒资格，已证实门槛受阻可按确认策略提前；未连接的测试源覆盖未知单独标记，不把未采集计入精确全量。用户将 30min 改为 15min，产生新候选预览，确认后生效；新的合法职责内需求自动纳入；部门职责转交正常重算。若 U 同时指出“状态 30 应是待验证”，仅 ED07 企业语义候选，不能与个人策略一次确认合并批准。企业版本更新且规则词义可证等价则重算，含义变更/不再可证则暂停相关选择器并提示重新确认，其他规则继续运行（T06 E03）。

验收复用 PER-002、T05 KF、EVO、CTX/FR：未确认候选无状态变化；调整后旧确认拒绝；跨用户/无权限预览不泄漏；不完整覆盖不伪造精确全量；新匹配自动生效且无重复弹窗；个人静默不改变企业事实/其他成员；企业规则错误反馈无自动修订；模型不可用时既有策略和手动操作可用；企业语义变化仅使受影响规则重评或暂停；撤权后旧预览不可使用。真实 DSH 组件与可信确认能力、目标宿主 API、预览性能及具体 UI 布局仍待验证；不声称已实现，不扩展工程授权。

### 3. 信号、影响及计算接口

复用 PER-004 Signal truth = true/false/unknown/not-applicable，分别保留 official vs derived provenance、quality、basis refs、rule version、evaluatedAt、仍获准 lastKnown。不是总风险分数，也不强迫唯一状态。必要输入缺失仅影响依赖该证据的规则；授权不可读材料不生成泄漏占位。保留 PER-004 最小信号目录：

| ruleKey | 必要可证条件 | 反例 |
| --- | --- | --- |
| deadline | 有效当前下一 milestone、未完成、适用计时与可比较日历 | 已完成/取消或不适用不继续逾期；日期不明不造分钟 |
| schedule-deviation | 同一节点可比较原计划/现计划/实际或合法改期 | 首次观测不冒充原计划；forecast 不等 actual |
| reported-block | 当前来源权威报告阻塞 | 断连/字段缺失不视为解除 |
| dependency-conflict | 直接必要前置及可比较交付/需求时间冲突 | 普通关联、可选项不推断阻塞 |
| prerequisite-block | 当前需要门槛、可证未满足且不能继续 | 有可用替代或尚未需要不自动阻塞 |
| execution-exception | 适用目标/环境/attempt 的真实异常和当前有效性 | 一次成功不自动恢复另一必要目标 |
| data-quality | 获准 stale/unknown/conflicting/unsupported 等 | 数据源不可用不等业务失败 |

业务图可有环，但当前仅已核实直接必要关系与批准门槛，不任意传递依赖/推测关键路径。时间日期粒度按 TimeFact 和获准 calendarRef；Atlas 基线未来三自然日含今日（10 日今日、11/12 临期，9 日及以前未完成逾期）只适用于已核实日期策略，instant/interval/uncertain 按实际精度/规则，不用 UTC 毫秒日差或套默认 30 分钟。多个下一节点保留各自信号，根层摘要按 Atlas 选择最近可证有效节点；有未知分支不宣称完整最早。源状态、计划、actual、forecast 不因计算或提醒而写回。

下列接口名称为实现示意，输入与输出沿 PER-002–006 及 DD-03 Evaluator/EvaluationBasis；不锁死新的 SDK DTO：

```ts
interface PerceptionEvaluator {
  evaluate(input: Readonly<AuthorizedPerceptionInput>,
    basis: EvaluationBasis): EvaluationResult<PerceptionComputation>;
}
interface PerceptionPort {
  read(scope: VerifiedReadScope, query: ApprovedPerceptionQuery):
    Promise<Result<PerceptionView>>;
  markSeen(scope: VerifiedReadScope, command: ExplicitSeenCommand):
    Promise<Result<ObservationReceipt>>;
  dismissDelivery(scope: VerifiedReadScope, intentRef: AuthorizedIntentRef):
    Promise<Result<ObservationReceipt>>;
}
```

AuthorizedPerceptionInput 包含一致授权事实、必要关系及语义、已批准 Profile/identity、当前 observation/episode、经许可 EventEligibility 和可靠前态/coverage、固定时钟；PerceptionComputation 包含 ScopeDecision/Signal/Impact/ActivityView/AttentionCandidate、稳定身份所需依据与合法依赖、nextDueAt；无 IO/实时全局时钟/模型调用。Event 分类、实时资格按 PER-003 cause/continuity/expiry，不以新读到等于新发生；状态重算合并但正式 occurrence 逐项处理。pure evaluator 不直接生成随机 episode/receipt ID 或持久写入，application 通过可信事务协调稳定身份和新周期。求值后重新核验全部 basis、dirtyGeneration、观察/策略版本、授权栅栏，依 DD-03 CAS 提交，否则重算或阻断。真实业务影响立即存在时不机械等待用户配置窗口；unknown 持续区间不累计为已证持续时间。Priority 仅按 PER-004 urgent/attention/informational/none，区别于真值与投递资格，不采用模型风险打分。

**P01-01 在组合工作台的实现。** [跨日演练](../../../packages/dsh-plugin/README.md#只跨日不改计划)将业务评估日与来源观察时刻分开。获准的当前读取可注入时钟，宿主的连接心跳唤醒同一授权观察。跨日后按业务时区、原始计划和未完成节点重算，不改变来源版本或收据。派生帧绑定版本、摘要和来源修订。历史查询、事实可见边界和新发生资格继续使用来源观察时间。沿用含今天三个自然日的合成口径，日历例外不自动顺延。范围限于当前已授权视图，未扩展到后台通知策略或企业停计规则。

#### 3.1 多来源复测怎样影响上线前置

[反例 #152](https://github.com/LordVenatagon/dsh-worknerve/issues/152)中，流水线 B 的通过曾掩盖流水线 A 的失败。沿用 [DD-04 §4](#dd-04) 的“前置验证”归属、分组与历史保留规则。本节说明[判定函数](../../../packages/worknerve/src/domains/perception/verification.ts)如何把多组观察汇总到任务和上线前置，范围限于 [#157](https://github.com/LordVenatagon/dsh-worknerve/pull/157) 的 NextGen 合成试用。

**先核对证据，再汇总。** 每个来源的有效截止时刻取工作区观察时刻和该来源观察时刻中较早者。无独立来源时刻的旧数据用工作区观察时刻。断连后要有严格更新的来源观察才能确认重连。重连只恢复判断资格，解除失败仍要有同一目标的有效复测。若新一版遗漏原失败，按 DD-04 拒绝矛盾更新，不能先删历史再算通过。

```mermaid
flowchart TD
    F["获准的验证事件与来源状态"] --> S["各目标独立判定 scopes"]
    S --> O["任务观察结论 observed"]
    O --> R["结合执行状态得到 result"]
    R --> P["直接依赖该任务的前置状态"]
    R --> C["上线阶段按任务去重统计通过数"]
    S --> E["每轮依据与恢复引用"]
    E --> V["工作台和绑定会话按权限展示"]
    P --> V
    C --> V
```

| 判定层 | 计算与反例 |
| --- | --- |
| 单个目标 | 断连、含通过记录但缺环境或版本、最新时刻结果冲突，依次标记 `disconnected`、`incomplete`、`conflict`，结论均为 `unresolved`。按同一时间点比较，不能靠输入顺序或编号打破平局。明确失败即使缺版本，也不能仅凭缺字段抹掉 |
| 任务观察 `observed` | 有分组且结论一致时取共同结论。只要同时有通过和失败就为 `mixed`，即便另有待核组也保留两种已知结果。其余组合及无有效记录均为 `unresolved` |
| 任务结果 `result` | 仅执行状态为 `done` 时采用观察结论。否则保留执行状态。即使所有目标复测通过，受阻任务仍是 `blocked` |
| 上线前置 | 对已结束的验证任务，`passed` 对应 `finished`，`failed` 对应 `failed`，混合或待核对应 `unresolved`。上线阶段仅统计实际引用且结果为 `passed` 的不同验证任务，另列覆盖范围和未解析引用。通过数不能决定上线许可、需求完成或个人提醒是否解除 |

**独立复验。** 使用[两条流水线的固定输入](../../../packages/dsh-plugin/src/backend/verification-trial.ts)，选择 R-101 的 T-101-3-1，执行状态为 `done`。A、B 都在 staging 验证 K1。下面的编号指来源内的尝试，前置列取 T-101-4-1 对该任务的直接依赖。

| 版本 | 本轮新增证据 | 目标组数 | 任务结果 | 前置 | 通过任务数 |
| --- | --- | ---: | --- | --- | ---: |
| 1 | A 回退检查 51 失败 | 1 | failed | failed | 0 |
| 2 | A 签名检查 51 和 B 回退检查 51 通过 | 3 | mixed | unresolved | 0 |
| 3 | A 断连，B 保持通过 | 3 | unresolved | unresolved | 0 |
| 4 | A 恢复，原回退目标 52 通过 | 3 | passed | finished | 1 |

在仓库根运行 `node --conditions=worknerve-source --test tests/integration/nextgen-verification-targets.test.mjs`，再按[安装版试用说明](../../../packages/dsh-plugin/README.md#两条流水线都报告了第-51-次尝试)从地图和绑定会话核对同一任务。第 2 版三个 51 必须能分别追溯。第 3 版保留 A 的失败依据，断连本身不新增未读，不能再确认第 2 版的在途读取。第 4 版仅 A 回退组以 `lastFailureId`、`recoveredBy` 关联 51 和 52 的事件引用。重启后查第 2 版仍应是混合结果。任一处把 B 的通过称为 A 的恢复、把三组计成三个通过任务，或让已撤权会话继续读取，都判失败。此例不替代 §6 的部署持续风险与个人策略验收。

### 4. 三类观察生命周期及持久身份

Activity（source attempt/target）、Event Attention（canonical Event.id）、Condition Attention（stable signal subject/rule/target + episode）分别计算；running/seen/true/eligible/accepted 是独立维度，任何一个不替代另一个。稳定身份包含可信个人观察域 o、必要安全分区及业务逻辑键，不含 UI 路径、profileVersion、accessEpoch、重试次数或标签。多角色同目标合并理由，不重复通知；不同目标/门槛独立保留。跨视图同 event 共用 observation identity。Condition episode 只在可证解除后再次成立时新建；true→unknown 保留旧 episode/合法 lastKnown、暂停依赖持续证明的提醒；重新获准/重启/新规则/重试不自动制造新周期。结束原因 cleared/not-applicable/scope-exit/excluded/revoked/corrected/expired 按 PER 分开，抑制不等业务恢复。显式 seen 只接受实际已展示且当前获准的 observation/event IDs 与 evidenceVersion；版本变化后只确认相符已见内容，新事件不被批量吞掉。hover、挂载、滚动、关闭弹窗、投递成功均不算已读。查看持续风险不解除真值。聚合只决定呈现，+N 不是未读或风险总数。

复用 §14 私有 perception_state、attention_receipt、consumer_progress、due_work 等表族；不另建通知 DB。补充字段归属（表名候选，随整体 DDL 收敛）：

| Record family | Key / essential data |
| --- | --- |
| personal_profile / proposal | (o,profileVersion/proposalId); confirmed rules, semantic/version, approval evidence, expiry, base version; proposal separate from active |
| perception_state | (o,observationId); stable basisKey/target, episodeKey, current truth/quality, eligibility/priority, reasons, current basis, endReason, valid seen evidence version, record version |
| attention_receipt | (o,intentKey); ref, approved trigger/stage/channel, status pending/claimed/accepted/failed/uncertain/cancelled, attemptCount, evidence version, expiry, claim/receipt version, safe sink acceptance |
| consumer_progress / due_work | DD-01/03; journal cursor or durable work obligations, dependency basis/generation, next due token, clock and scope |
| current activity / derived signal view | rebuildable authorized projection, with stamp; not second source truth |

intentKey = stable AttentionRef + approved meaningful stage/trigger + local channel, scoped o；CAS unique claim 防多 tab 或重启并发重复。活动和派生风险可重建，seen/episode/intent/receipt/进度不可当普通缓存丢弃；去重保留覆盖已声明有效/replay 窗口。无旧 receipt 可证时旧基线 history-only，不假装所有旧事件未读。profile confirmation、markSeen/dismiss 和 evaluation 各自 owned commands 幂等，统一可信事务边界。具体 receipt lookup、撤权、重启沿 DD-01–03。

### 5. 提醒、恢复与终态退出的原子处理

```mermaid
sequenceDiagram
 participant R as Reactive Kernel
 participant C as Authorized Context
 participant E as Perception evaluation
 participant T as Transaction owner
 participant D as Local delivery coordinator
 participant U as Authorized host/UI
 R->>C: Current basis + eligible committed changes
 C-->>E: Approved inputs / fixed clock / previous valid relevance
 E->>E: Scope / signal / impact / event / attention reconcile
 E->>T: CAS observation / intent / due / progress
 alt committed
 T-->>D: Wake pending intent
 D->>C: Recheck current proof / profile / expiry / seen
 alt still eligible and allowed
 D->>T: Claim stable intent
 D->>U: Final verified handoff
 U-->>D: Accepted / failed / uncertain
 D->>T: Store outcome
 else no longer eligible
 D->>T: Cancel or defer
 end
 else stale or failed
 T-->>R: Retry latest basis or block, no cursor advance
 end
```

投递 claim 持久化并以 stable intent CAS；当前许可、guard、scope、Profile、truth/episode、seen/expiry、actual sink 全部重验。外部 handoff 非业务事务，不保证 exactly-once；accepted 是宿主接受，不是用户看到。已证未送或宿主稳定幂等 key 时才有界同 key 重试；崩溃后 claim 未证、宿主已接收但 receipt 未落库且无幂等/查询能力→uncertain，不盲目重发；静态风险和有效未读仍可查。无可靠本地通知能力仅原位观察，不自行开启外部消息渠道。用户明确查看 Event 可取消其未发提示，不改持续风险；恢复、排除、撤权或旧意图过期取消/抑制对应投递。冷却/升级仅依已确认 PER-005 规则，不固定重复催促。due scheduler 重读当前 basis，不补播休眠期间全部过期通知。数据持久化失败不宣称可靠回执或清空历史成全部未读；若底层权威仍可信且许可，保留安全静态观察并显式诊断，否则 fail closed。

**终态与转交关键例外（已有 PER-005 Accepted 2026-12-08）**：同次可信 business 提交将原本已纳入的需求置正式完成/取消，根行立即归档；转交重新计算剩余有效理由。保留同次新增 E1 的一次短时提示候选仅当可证前一基线相关、当前 ACL/guard/个人策略许可、连续实时资格、未查看且未过期；前一基线绝不是当前读权限。将 scope 退出、event candidate、intent/episode、cursor 同一消费事务处理，失败不推进；不等待提示送达才移除根行。若状态合并跨过终态事件，必须从可证对应前后 lineage 重建资格，否则只历史。重复 E1、回填、知识修订、用户取消关注、仅历史或撤权不产生例外。真实重开 E2 在当前规则匹配时重新纳入，仅新实时事件有新资格。不新增特别通知队列、常驻完成列表或历史召回承诺。

### 6. 贯穿样例及 Atlas 输出

合成 REQ-050 DEP-7 在 10:00 失败，已获准发起人确认即时策略，测试需要该目标环境且确认 30min 容忍，负责人依实际交付门槛。Event 保留一次 occurrence；发起人 eligible，测试 deferred，负责人等待证据。10:10 新 attempt 失败是独立 occurrence，同一持续目标异常不重置 episode；若 10:20 已核实目标恢复，当前 condition false/cancel due 与 pending，失败仍历史；若 10:30 连续性证明充分且异常仍适用，测试首次 eligible，时钟触发不生成业务 Event；若 10:15 撤权，旧 due/intent/缓存立即失效；若断连，当前 unknown + 合法 lastKnown，不能自动升级为阻塞或清除。若 10:05 已证明门槛不能继续则按确认策略提前，不需等待 30min；若替代可用则不推断测试受阻。随后需求权威完成及 E1 依 §5 终态规则处理。

PER-006 PerceptionView/stamp → presentation WorkbenchProvider/Atlas，根层 scope/真实阶段/下一节点/持续风险；部署 activity 为原适用层级短暂活动、success 可合格短时提示；Event 真实时间锚点、共享 seen、+N 静态；详情保留 formal/derived/unknown、可证来源及合法定位。既有 Atlas 4.5.6 视觉、手势、呼吸、布局、Inspector 与 P2 不改。Perception 不根据 DOM mount/动画决定 seen；后台更新不强制移镜头/焦点；UI 关闭不停止获准计算，宿主退出不承诺常驻。Agent 只经 Context 最小授权事实/影响理由消费，个人静音不隐藏必要约束；异常映射/覆盖候选依 ED07 分流，感知策略错误由 PER owner，来源正式事实问题由来源维护方。

### 7. 文件布局和验收

```text
packages/worknerve/src/domains/perception/
  domain/
    relevance.ts
    profile-rules.ts
    event-eligibility.ts
    activity.ts
    signals/
    impact.ts
    temporal-impact.ts
    attention.ts
    episode.ts
    observation-identity.ts
  application/
    evaluate.ts
    reconcile-observations.ts
    preview-profile.ts
    confirm-profile.ts
    mark-seen.ts
    dismiss-delivery.ts
    deliver-intent.ts
    project-view.ts
    recovery.ts
  ports/
    authorized-context.ts
    profile-store.ts
    observation-store.ts
    local-delivery.ts
  tests/
  index.ts
packages/worknerve/src/kernels/reactive/  # generic dependency / due
packages/worknerve/src/kernels/transaction/ # atomic owned updates
packages/presentation/ # Atlas rendering/gesture and provider DTO
packages/dsh-plugin/ # actual host delivery adapter
```

仅为文件职责示意，具体拆分可逆由 Codex；不建空文件。Pure domain 不 import Effect/DB/DSH/React；app 注入窄 Context/transaction/clock/host ports；共享 reactive 不 import 感知实现；不建立第二授权、事实、事件或通用通知权威。验收直接复用 PER-007 90 个唯一验收 ID、P2/FR（不新增 release gate）：未配置 Profile/冲突/显式确认/撤销；同授权不同个人；七类规则正反例、四值与质量、日期边界及暂停；依赖空集合/移动/多角色/时序及 clock/recovery；重复事件/历史回填/纠偏、A→B→A；稳定 episode/seen 跨层和多 tab、+N/聚合、关闭动效静态风险；终态/转交原子退出和一次提醒；commit/claim/handoff/receipt 各崩溃窗口、unknown delivery、权限失效、host shutdown；同一 basis 增量与独立全量 oracle 等价。独立测试、实际 DSH 投递及历史、真实企业门槛/ACL、性能和持久故障仍待既有授权路径实证。

本轮仅对 GitHub 现行 PER/SEM/FR/软件设计静态审查及软件承接设计，未执行工程测试、未改代码、未安装依赖或创建任务；未最终确定阈值、物理 schema、实际宿主 delivery API 或框架版本。DD-06 Proposed，下一步 DD-07 Agent Binding / Host Bridge（T04 固定 scope、会话定位、活动与产物证据）；T03 Theory Complete 原状态不变。
