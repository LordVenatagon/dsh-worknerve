# WorkNerve — 企业接入治理与知识演进（DD-08）

[统一软件设计 / J06](README.md#j06) · [项目导航](../../README.md) · [完整讨论与原始图表](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/INTEGRATION-EVOLUTION.md)

**现行阅读版 · 2026-12-10。** [J06 §5](README.md#j06) 的 F1–F5 已整体批准；下文原审计日期、Proposed/候选标题及图源保留以兼容原引用和追溯。它们不再表示 F1–F5 待批准，也不将原明确待实证、待详细设计或未来范围升格为已实现/已授权。具体决策边界与退出以 [J06](README.md#j06) 为准。

 本卷负责企业资产、精确制品审批和实例生命周期、反馈核实与知识修订、产品 Skill 的原生装配和模型能力记录。Integration 拥有批准与激活，Evolution 拥有核实/纠偏协调；安装不等于修复。T05 A01–09、T06 E01–04 已确认逻辑；DD08 软件收敛原则已纳入 F3 正式基线；联合退出仍 Open。模型能力画像 V1 离线优先、仅记录、不参与决定，非主链前置。系统级 Adapter、任务执行属于后续同一大版本，不提前建设。

**直接阅读路径：** DD08 §21：权威与接入 → Skill/离线模型记录 → 反馈/事务 → 修订/恢复 → 样例/验收与收敛约束。

**状态规则：** 本卷是相应详细设计唯一正文；现行已确认约束、审阅候选与待实证能力须区分。原领域权威、J06 的批准状态及 FR/P2/EP 优先。文档重整不构成 Theory Complete、Task Ready 或工程授权；原讨论中的基准、评审过程及历史替代方案以固定版本追溯。
<a name="dd-08"></a>

## 21. DD-08 Integration & Evolution 软件详细设计（Proposed，2026-12-09）

**现行约束（T05/T06 逻辑已确认；DD08 软件基线已批准、正式 T-DoD Open）。** 承接 [T05 A04–09 与 §5](../../INTEGRATION-LIFECYCLE.md)、[T06 E01–04](../../INTELLIGENT-EVOLUTION.md)、[ED06](../../adapter/ED-06-PACKAGE-AND-LIFECYCLE.md)、[ED07](../../adapter/ED-07-FEEDBACK-AND-EVOLUTION.md)、[C08](../../adapter/T02-INTEGRATION-CONTRACT.md)、DD06 §2.1 与 J03。当前只实现已确认范围的企业资产/知识/个人反馈接缝；不重开 T02、不批准新接口或扩大工程权限。Integration 与 Evolution 分所有权，精确制品批准、修订、实际纠偏与成员独立状态不合并。

[原审议过程及基准](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/INTEGRATION-EVOLUTION.md#21-dd-08-integration--evolution-软件详细设计proposed2026-12-09)。

### 1. 责任平面和代码归属

```mermaid
flowchart TD
 subgraph E[Enterprise maintainer: independent adapter project]
 K[Platform profile / semantic descriptor / mapping rules]
 B[Inspector / Builder / Evolution skill]
 V[Independent validation / authorized approval]
 P[Immutable reviewed artifact / release record]
 B --> K --> V --> P
 end
 subgraph W[Member local WorkNerve: trusted runtime]
 I[Integration use cases / Catalog / ED06 Manager]
 A[Authorization / credential broker]
 R[ED05 Adapter Runtime]
 D[Data Kernel / C08 commit]
 X[Reactive Kernel / authorized Context]
 F[ED07 Feedback / impact routing]
 G[KnowledgeGuard / precise correction]
 U[Perception / Atlas / DSH Binding]
 I --> A --> R --> D --> X --> U
 U --> F
 R --> F
 F --> G
 G --> I
 G --> D
 G --> X
 end
 P --> I
 F -. approved minimal export .-> B
```

图为运行协作关系，不是 import DAG。企业制品知识由 ED02/03/04/06/07 管理，源事实由 C08 管理，个人 Profile 由 PER-002 管理，Scope 由 Binding 管理；不存在第二知识权威或通用记忆系统。企业业务知识是 Platform Profile、Semantic Descriptor、Mapping Rules、approved applicability/authority 的精确组合，Semantic Registry 仅索引已经批准的资产；真实角色/责任/流程实例为当前授权事实，不固化在企业共享制品中。系统级 Adapter 及系统工程资产后续 V1 任务工作台承接，第二宿主后置 V2。企业维护工程示意 platforms/、semantics/、connectors/、mappings/、fixtures/、tests/、manifest；实际格式遵 ED06，不把此示意作为新制品契约。公共运行内核不 import 私有企业工程，不为每名员工复制规则或运行 Builder。

```text
packages/worknerve/src/domains/
  integration/
    domain/                 # asset space, exact release/installation/instance lifecycle
    application/            # catalog, inspect/install, connect, enable, upgrade, leave
    ports/                  # trusted catalog channel, credential ref, artifact staging
  adapter/                  # DD-05 execution, shared semantic registry
  evolution/
    domain/                 # ED07 cases, classification, correction plan
    application/            # triage, impact preview, prepare export, verification
    ports/                  # approved evidence, validation, release and guard commands
  perception/               # DD-06 / PER-002 only personal profile authority
  binding/                  # DD-07 only binding / actual host activity
packages/worknerve/src/kernels/   # existing §13 Data / Authorization / Reactive boundaries
packages/worknerve/src/infrastructure/
  asset-channels/           # trusted Git/registry/offline implementation
  persistence/              # owner repositories, common transaction
  credentials/              # trusted host/OS implementation
packages/dsh-plugin/        # trusted user confirmation, native interaction
```

路径是职责示意，以 §13 实际包组织为准，非强制新包或空目录。若既有 adapter/control 已承接 Integration，保留同一 owner；Evolution 仅窄用例组织和 ED07 实现，非独立后台模型、审批平台或第二 Feedback 服务。domain 纯 TS，application 注入窄端口，可信 composition 绑定 ED06 Manager、ED07 Controller、现有 Authorization/Broker、KnowledgeGuard 和 C08 owner transaction；不以循环 import 实现图中的反馈。企业扩展只依赖 SDK/Protocol，不访问本地 DB、凭据、审批、模型路由或原始 Context。最小部署仍单可信 owner，实际 DSH isolation 与 credential capability 须实证。

### 2. 首次接入及成员使用路径

<a name="change-desk-review"></a>

**已知平台的原生工程操作（2026-12-20，本机合成）。** [安装版 DSH 操作](../../../packages/dsh-plugin/README.md#workshop)使用独立配置、原生注册工具与本机固定接收端。新会话首次入队时，按当前工作区、会话实例、用户消息、Turn 与工具调用复核归属。预览与提交之间再核验一次。原生会话只表达检查、补证、选择或停止。业务读取与工程操作分别装配，个人包不加载工程工具和验证器。

[接入工程](../../../packages/worknerve/src/composition/release-workshop.ts)通过公共 Connector 核对部署、账号、修订和分页。企业[流程与字段定义](../../../examples/change-desk/definitions.json)单独绑定来源及原生证据摘要。确定性 Mapper 按流程、状态和生效审计解释编辑。证据冲突、未核实或错归属时停止。接入人选择已展示的精确候选，[本机启动器](../../../scripts/trial-workshop.mjs)按工作区及会话实例单独保存依据、尝试、摘要和检查点。独立验证器用预先指定的另一份原生修订核对复用、修订和新组合，禁止从回放样本重选规则。留出内容和断言差异不回传给工程助手。交接只复制制品与报告，重启复核当前候选与导出状态。这里实证的是已知平台的公开合成场景。固定接收端未评测模型生成能力，公开留出不承担未知平台盲测或正式验收。

**已知平台的新组合交接（本机合成演练，2026-12-20）。** [Linden 操作路径](../../../packages/dsh-plugin/README.md#package-trial)将[合成企业工程](../../../examples/change-desk/)和[公开留出验证](../../../verification/change-desk/verify.mjs)置于公共构建之外。沿用下文离线候选入口，冻结组合后用另一版原生分页和固定预期核对日期与依据。验证器对实际制品字节重开同一编译映射器，并要求错账号、缺页、错字段和非生效审计均被拒绝。回执和候选均无激活权限。[演练许可](../../../scripts/trial-policy/change-desk.json)属于受信启动器，独立固定候选、预期、回执与制品摘要，只授权指定合成范围和读取操作。数据制品不携带账号、原生样本、代码或信任根。

[个人装配](../../../packages/worknerve/src/composition/release-handoff.ts)复用安装、授权、启用和恢复流程。账号、实例、业务范围、制品和个人可见性隔离持久状态。实际读取使用原变更台 Connector、Mapper、SQLite 提交、授权投影、SSE 和显式绑定的原生会话。每次准入复核当前许可，空闲订阅也检查失信，不依赖下一次业务同步。仅在受信启动器和预置许可完整的本地模拟中使用。此演练没有生产批准或发布能力，不覆盖任意代码装载、未知平台盲测或 FR-04/05/06/08 整体验收。

**个人接入的本地合成演练（2026-12-20）。** [安装版 DSH 操作路径](../../../packages/dsh-plugin/README.md#cedar-trial)只允许固定摘要的数据文件选择内置的合成变更台和可选日历。维护测试独立复建、回放固定样本并核对摘要，成员端不运行 Builder。安装、个人授权和启用分开，日历另有授权、窗口和水位。同一授权期、业务解释和来源内的切换保留已确认关联和进度，旧轮次及视图失效。撤权后重新授权不恢复此前关联。停用并撤权后可确认卸载，保留已提交事实和稳定来源标识。此路径没有企业批准、外部发布或执行任意代码的权限。

**已知合成平台的离线工程入口（2026-12-20）。** [Change Desk 操作示例](../../../packages/dsh-plugin/README.md#离线交接企业映射候选)只覆盖 R-101 排期读取。按 [DD-05 §1.1](BUSINESS-DOMAINS.md#dd-05) 分层，[工程入口](../../../packages/worknerve/src/composition/release-engineering.ts)将明确指定的合成范围交给现有 Connector。只有卡片、编辑与最终审计在同一完整修订内相互印证，才能复用精确的企业解释或把已知流程与日期字段重新组合。候选只携带固定 TypeScript Mapper 的有限参数、范围、平台与游标契约版本、基线以及证据引用。接手人另行给出预期摘要，核对候选和本地受信版本后，用同一 Mapper 对新样本并排回放，禁止从新输入改选规则。

[Integration 的比较](../../../packages/worknerve/src/domains/integration/release-review.ts)按原生修订去重并检查相邻前后值、快照和分类型记录身份。发生与采集时刻分别按来源修订顺序核对，允许相同，不得倒退。摘要包含未用于排期的原生字段，忽略切页与等价时区差异。单样本、非连续样本和冲突分别说明限制。反馈可用同一入口分别重放原版本和新版本，以规则、修订、编辑、审计和内容摘要定位差异。候选不能更改历史事实、检查点、未读或正式企业规则。这里只验证公开合成样本的开发候选，人工语义核实、独立验收、ED06 分发批准、ED07 纠偏及 #10 的未知平台盲测仍按原边界执行。

优先已有已批准公共/企业制品；未知平台才由获准维护者触发 ED02/04 Inspector/Builder，输出候选、独立 oracle、人工核实、不可变制品。没有可验证语义则 unknown/不支持，不猜测。沿 T05 §5.2 已有 GitLab 私有目录+Generic Packages 参考路径或 ED06 精确 locator/离线包，不强制 GitLab、不默认互联网安装、无中心服务。复用仓库已核实的官方产品对照：GitLab repository files/raw 支持精确 ref，Generic Packages 以 project/package/version/file 定位；GitHub Packages 资产许可可能独立于业务许可；ED06 pnpm deploy 仅候选构建方式，实际封闭依赖和签名/等价信任仍验。此轮复核已归档证据，不声称重新验证现行外部服务版本。

```mermaid
sequenceDiagram
 actor U as Member
 participant I as Integration application
 participant C as Trusted catalog / staging
 participant M as ED06 Manager
 participant A as Authorization / Broker
 participant R as Runtime
 participant X as Context / Perception
 U->>I: Register approved asset locator / refresh
 I->>C: Current asset permission and pinned revision
 C-->>I: Authorized exact artifact candidates
 U->>I: Select exact digest and confirm installation
 I->>M: Inspect / install verified immutable package
 M-->>I: Installation ref (not enabled)
 U->>I: Configure personal source / credential slot
 I->>A: Verify actual source identity and scope
 A-->>I: Binding / partition / epoch
 I->>M: Configure and enable with current trust
 M->>R: Authorized baseline with new generation
 R->>X: Commit covered source facts / authorized projection
 X-->>U: Initial legal view + coverage / limitations
```

四类状态独立：资产渠道连接/可见性、制品安装与信任、个人来源认证与许可、实例运行健康及覆盖。安装不授权业务，目录刷新不激活代码，资产渠道断网不等同业务撤权，已知制品失信则阻断相应运行，源账号变化不能复用另一人的 checkpoint。启动先复核信任/身份/未完成 journal/guard，再恢复实例，合法独立实例可继续。成员 leaveSpace 先阻断对应 connection/instance 的消费，持久清理 journal 及引用，不删其他成员数据、不重用旧权限；重新加入需新核实。普通成员使用已验证资产不需要逐次 Agent 审查。


#### 2.1 实际软件实现路径：原生 Agent + 专项工程工具 + 可执行工程（Proposed）

2026-12-09，用户指出上一轮仅有职责和链路，未明确如何实施。本节补软件装配及完整操作样例，不重写 ED02/03/04/06/07 权威契约。基准 404399bd047deb45cd452d5da788bfbb64fd6770，实读 ED01 §4/6、ED02 §2–5、ED04 §2–5、ED03B、§4 DSH 原生证据、§13 包结构及当前 main package.json/src/tests。实际 main 只有 src/sim03/{adapter,connector,runtime}.ts、src/sim04/{rules,runtime}.ts 和对应测试，pnpm 12.18.0、Node ^24.16.0、TS 5.9.3、Ajv 8.18.0；并无下述正式 Skills/Tools/工程模板/runner 或 DSH 接入实现。原生 tool 注册、Skill 加载、可信 caller/确认、隔离工作区与浏览器、模型交付许可按实际支持 DSH 版本实证；原有上游固定源码仅作候选依据，非实际宿主测试。

**首选实施形态**：复用 DSH 原生 Agent 的阅读/推理/代码生成，WorkNerve 插件提供三个标准 Skill 入口（Inspector、Builder、Evolution）及配套资源和窄 native tools（详 §2.2）；没有新的 AgentLoop、MCP server、通用工作流/低代码系统。Skill 是工程指导而非安全控制；可信 Integration/Evolution application 驱动已有 ED02 InspectionController、ED04 BuilderController、ED06 Manager、ED07 Controller；实际构建/验证 runner 可由可信本地命令入口和独立测试进程承接，不能仅依靠 Agent shell 退出码。Agent 生成独立企业代码工程，不写公共 WorkNerve 核心、审批/验收域、生产数据库。普通业务同步只加载已批准制品，不加载 Skill、不调用模型。优先固定模板+公共连接/SDK，缺失能力才生成必要代码；不引入第二 DSL。

```text
packages/dsh-plugin/
  skills/{platform-inspector,adapter-builder,adapter-evolution}/SKILL.md
  src/backend/engineering-tools.ts           # register and resolve trusted caller
packages/worknerve/src/domains/integration/
  application/{inspect,build,review,install,connect}.ts
  ports/{observation,workspace,build-runner,validator}.ts
packages/worknerve/src/domains/evolution/application/ # ED07 repair coordination
packages/worknerve/src/infrastructure/      # trusted journal, bounded runner, observation adapters
packages/adapter-sdk/                        # ED01 / ED03B production SDK (existing §13 boundary)
```

文件名示意，模板/Skill 可随可信工具发布，不提前建空目录或锁定实际宿主 manifest/slot；生产 SDK 的包名遵 §13，若实际命名不同以实现协调为准。工程创建工具以 ED01 §6 资产布局为模板，依赖版本由已验收 SDK/lock 固定；明确选择获准工作目录，不扫描其他仓库。工程目录不含隐藏 oracle、秘密和生产数据库；独立验证器与 fixture 由可信验收方控制。候选构建先 schema/lock/dependency/static review，再在经验证隔离且无企业凭据的环境中运行编译/自测/独立验证；仅隔离进程或 TS 类型不足以证明安全。缺隔离/真实身份/可信确认则禁止相应自动化，允许手工脱敏导入、人工核实与获准独立工程验证，不能假装通过。

**工程操作与实际工具接缝**（以下 tool 名及 payload 为候选内部 DSH 注册接口，不是既有可执行命令或新 rc.2 wire）：

| 工具候选 | Agent 提供的输入 | 可信执行及输出 |
| --- | --- | --- |
| worknerve_inspect_start | approvedTargetRef, requestedCapabilities | ED02 start：解析可信 permission/actor、批准来源、预算；返回 inspectionId/allowed actions |
| worknerve_inspect_observe | inspectionId, actionId, selectedInputRef | ED02 execute：绑定已批准 tab/文档/HAR；仅本地受控观察，返回脱敏证据/限制；不返回秘密 |
| worknerve_inspect_finish | inspectionId, candidateProfileRef | ED02 finish：校验精确引用、候选范围、未知和阻塞；返回 Profile/evidence/可交接能力 |
| worknerve_build_start | profileRef, requestedCapabilities, approvedWorkspaceRef | ED04 start：固定 SDK/证据/复用资产、模板、独立工作区；返回 buildId/attemptId |
| worknerve_build_candidate | buildId, exactSourceRef | 可信 build runner 执行固定受审脚本，产生实际日志、制品摘要、CandidateManifest；Agent 不自报 success |
| worknerve_validate_candidate | buildId, candidateRef | 独立 validator 检查实际待发布字节、协议/HTTP/语义/Context/隔离；返回独立报告及安全诊断 |
| worknerve_prepare_review | candidateRef, reportRef | 获准本地预览状态/流程含义、证据、能力/限制、依赖、精确摘要；待可信用户/维护者明确确认 |
| worknerve_engineering_status | operationRef | 授权查询相应 ED02/04/06/07 checkpoint、诊断、可继续步骤；不触发新模型/真实请求 |
| worknerve_feedback_propose | authorizedEvidenceRef, suspectedCategory, explanation | ED07 提交候选或返回 PER-002 等正确分流，不能自行修改/审批 |

审批、安装、真实来源认证、启用、企业发布和外发均由可信明确操作及原 owner 执行，不把 Agent 工具参数中的 approved:true 或自然语言当许可。每个 tool 都由可信宿主取得 caller、当前权限和路由/保留限制，Agent 不能通过字符串选择其他主体、原始 URL、任意网络/命令或任意路径；调用允许范围和结果投影由控制器检查。会话里的模型不能获得 CDP 全局 endpoint、token、原始 HAR 或未经许可真实业务样本。具体宿主能否限制通用 shell/browser 工具权限须实证，不能仅限制 WorkNerve tool 就宣称整个 Agent 沙箱安全；无法限制时使用隔离工程工作区/手工导入等合法降级。

**真正执行一次企业需求平台接入（完全合成，非真实企业）**。用户选择目标“显示本人获准进行中的需求、排期和测试部署”，不是“自动扫描公司所有系统”。初期只实现需求读取能力，后续独立接入部署，覆盖明确缺失。

1. 用户创建或选择企业工程，批准指定平台及只读范围；Agent 先查是否已有适用公共/企业资产，有则先复用。无文档时，本地 Controller 绑定已选浏览器 tab，用户正常执行需求列表、详情和翻页；被动记录已获准页面与网络相关证据。Chrome CDP/HAR 只作观察入口；实际运行优先企业允许且验证过的直接 HTTP；否则已证明安全、可持续的浏览器读路径，均不可用则自动能力 blocked。
2. 假设观察到 POST /api/requirements/query 返回 items/total（此路径及字段纯示例），页面显示记录 REQ-101、flow X、status 30、planEnd 2026-12-18，另一流程 L 同 status 30 显示开发完成。Controller 关联 UI 与请求，筛选并生成合成/获准结构样本；不因 POST 断言写、不因 GET 断言只读，明确验证 readSafety、业务允许、分页终止、身份和范围后才可登记 operationKey=requirements.list。证据不足则不能编入实际可执行列表。
3. Inspector 生成 profiles/requirements.json（操作、参数/响应 schema、分页、认证模式、限制），semantics/requirements.json 的候选定义；集中询问：X 的 30 是待审核还是开发完成？planEnd 是需求计划还是实际完成时间？由获准业务人员对证据核实，未知不填默认值。模型只能提出解释，业务证据及核实决定适用条件。个人认证材料只交 Broker。
4. Builder 根据固定 SDK 模板生成 adapter-definition.ts、connectors/requirements.ts、mappings/stage.ts、fixtures/、tests/、manifest、package/lock。Connector 调用 ED01 ReadPort.read(operationKey, approvedParams, signal)，解析页面/错误并返回 ReadPage；Mapper 通过 ED03B TS SDK 把 flow/status/planEnd 等获准输入变成标准候选。Runtime 负责 EntityRef/authority/evidence/Resolution/事件/提交，生成器不直接写 SQLite。下例只演示纯语义选择，非 rc.2 字段或可直接编译的 SDK ABI：

```ts
function meaning(flow: string, status: number):
  "development-completed" | "waiting-code-review" | "unknown" {
  if (status === 30 && flow === "L") return "development-completed";
  if (status === 30 && flow === "X") return "waiting-code-review";
  return "unknown";
}
```

具体语义值由 ED03 Descriptor 决定，真实实现使用 Decision、evidenceRefs、inputRefs/outputRefs、groupKey、适用范围与未知/缺失策略。planEnd 只生成经核实的计划 TimeFact，不能凭未来日期或 stage 值生成实际完成证据。

5. Agent 通过获准工程编辑能力修改文件；可信 runner 对精确源码/锁/SDK 进行编译/开发测试和打包，固定产物摘要。独立测试方另行提供预期：L/30 完成、X/30 待审核、未知流未知；跨账号/分页/业务错误 envelope/限流/撤权/恶意制品均有真实 harness 断言；不能以 Agent 编写的自测替代独立业务 oracle。实际构建命令以生成工程 package scripts 与受审锁定工具为准；候选 template 可提供 build/test/package 脚本，尚无现成 worknerve CLI。未验证的部署能力不进入 allowlist。
6. 本地预览按能力展示已识别字段/语义、样本输入→预期输出、覆盖不足、核实项、独立报告、精确待批准 digest；获准维护者批准确切制品与能力，之后 ED06 安装、个人认证、启用及真实获准 baseline。未安装/未授权时预览不使用生产 Runtime。用户无需手工写 Connector 或 TypeScript；若无获准维护者，保持候选，仅允许原契约下的合法验证，不自动发布。
7. Runtime 后续按 DD-05 以同一获准 operationKey/实际账号读取，C08 提交，DD-03/04/06 计算并展示；与 DSH 会话是否仍打开无关（实际后台生命周期需验证）。其他成员只安装已批准精确制品、配置自己的账号/范围；无共享私有业务缓存。新增部署平台重复最小能力接入或复用已批准公共 Adapter，不需要重新生成整个需求 Adapter。

```mermaid
sequenceDiagram
 actor U as User / maintainer
 participant A as DSH native Agent + Skills
 participant C as Trusted engineering tools
 participant P as Approved local observation
 participant W as Enterprise workspace
 participant V as Independent runner / reviewer
 participant R as ED06 / Runtime
 U->>A: Connect requirement platform
 A->>C: Start inspection with approved target
 U->>P: Normal list / detail / page actions
 C->>P: Scoped observation
 P-->>C: Local evidence
 C-->>A: Authorized sanitized evidence
 A->>C: Candidate profile and questions
 U->>C: Verify semantic claims
 A->>C: Initialize build from exact SDK/profile
 A->>W: Write Connector / TS Mapper / tests
 C->>W: Build fixed candidate
 W-->>C: Artifact digest and dev evidence
 C->>V: Validate exact artifact (independent oracle)
 V-->>C: Verified report or limited failure diagnostics
 C-->>U: Exact review / capability preview
 U->>C: Trusted approval (if authorized)
 C->>R: Install / separately authenticate / enable
 R-->>U: Authorized baseline and coverage
```

**进度与中断**：不另外建立通用 workflow 状态机。ED02 InspectionResult/ED04 BuildStatus/ED06 lifecycle journal/ED07 case 各自为权威；复用 DD-01 owner persistence/command receipt，增加必要的工程会话关联索引（principal/workspace、sessionKey if proven、operationRef、ownerKind、checkpointRef、artifactRef；无会话内容/秘密）。每项动作保存合法输入 digest/attemptId/结果及 safe receipt；重启从 owner checkpoint 重新核验许可/精确输入，不能自动重新调用模型、重放读请求、执行构建或批准。暂停期间不阻塞已有合法 Runtime。用户在原 DSH 会话或受控本地入口查看当前进度、恢复/取消，实际会话导航及后台生命周期遵 DD-07。取消关闭新操作，迟到结果拒绝；未知外部效果查 receipt，不盲重跑。Skill 的自然语言进度不作为工作状态。

**后续纠偏实际做法**：Workbench 对某对象反馈→可信提取 rule/digest/group/authorized evidence→ED07 case。疑似错误只候选；核实错误后 C08 guard 隔离。Evolution Skill 获取精确旧工程及允许的报告/证据，修改最小 Descriptor/TS Rule/公开回归样本，重复可信构建与独立验证，生成新精确制品；原维护者批准后成员升级，C08 按 group 纠偏并触发 Reactive 重算。没有长期自动 Agent 或模型每次分析；企业审批和个人策略确认分开。同一个 UI/会话可展示结果而不能共用权限。无法重取或保留合法原证据则维持 unknown/隔离，不推造历史。

**首个工程纵切片（候选，非新授权）**：先复核已存在 #9 SDK 和 SIM03/04 代码及正式目标包布局，不另造相同 SDK。第一纵切片为固定合成平台→获准证据导入→模板生成一项真实 HTTP 读取能力→精确构建→独立 oracle→制品安装→个人 baseline→Context/Workbench 输出；先通过 #10/#11 及依赖的相关验收，再接真实 DSH tool/Skill 和允许的企业观察途径（按 EP 实证条件），复用 #12 实现同一工程一处规则修订及 C08 恢复。独立测试不依赖 DSH；实际宿主 caller、权限/隔离/凭据/模型路由、Skill 加载及 native tool API、Chrome/CDP 版本、构建/签名/审批及 UI 需单独实证。未执行任何代码、构建、真实企业访问、独立 Agent 或渲染；本节的路径和工具命名均为建议，未确认、未派发，不改 T05/T06 状态。真正完成判据是实际生成新 Adapter 并独立通过端到端测试，不是手写固定 fixture Adapter 或展示一段 Agent 对话。


<a id="workshop-a1-a2"></a>
##### 2.1.1 Adapter Workshop · 已知来源自主核对与 DSH 原生意图接入（A1/A2，Proposed）

2026-12-21 · 基准 [eab5aebc](https://github.com/LordVenatagon/dsh-worknerve/commit/eab5aebc58a06aa849e2a68627c25733f400fde6) · 关联 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2)、[#162](https://github.com/LordVenatagon/dsh-worknerve/pull/162)。[ADR §5](../../adr/adapter-workshop-boundaries.md#5-工作坊交互与状态) 记录边界与实验。本节负责首个实现切片。沿用 [ED02](../../adapter/ED-02-PLATFORM-INSPECTION.md)、[ED04](../../adapter/ED-04-BUILDER-AND-INDEPENDENT-VALIDATION.md)、[C08](../../adapter/T02-INTEGRATION-CONTRACT.md)。本提案未获工程授权，不改变已批准的 DD08 行为。

**交付结果。** 在独立的本机合成工作坊，用户一次说明目标即可看到该部署能解释的交付计划、证据、限制或具体阻塞原因。成功只到可核对候选。用户另一次明确选择才送验。A1 不依赖模型；A2 接受真实 DSH 模型的有限提议，走同一核验逻辑。两者均不建工作坊账号、浏览器桥、通用 AgentLoop、调度服务、外部 SDK 或新协议。未知平台发现、跨会话恢复、并行多目标执行、真实企业接入和通用分发另审。只提供系统名时在本切片仅列已登记能力；无目标绑定时不自行选择账号或部署。

**用户可见样例（公开合成预期）**

| 输入 | 应显示 | 不得产生 |
|---|---|---|
| A1「分析 linden」或 A2「帮我看看 Linden 的排期，哪一天是正式交付计划？」 | Linden / bay / R-101，第 7 版，定义 LIN-7；正式计划 shipOn 由 18 日改到 20 日，plannedDate 表示测试。显示新组合、依据、候选摘要和下一步 | 需求已完成、已批准、已安装，或从一次变更推定全部历史 |
| 「分析 linden 对照」 | 独立核实另一个部署的完整分页和定义，候选字段为 plannedDate | 继承主部署的 shipOn |
| 指定缺证或冲突演练 | 缺定义时请求同部署同修订定义；定义冲突时列出冲突字段和适用范围。结束本轮 | 猜选日期、自动冻结、等待用户持续点击 |
| 「进度」或「依据」 | 当前会话已有检查点、完整性和可用下一步 | 新分析、模型补全、自动重验或交接 |

**实现边界与依赖**

```mermaid
flowchart TD
  U["DSH 本人当前消息"] --> A["A1 明确指令"]
  U --> B["A2 Inspector 提议"]
  B --> G["宿主核对路由、目标和许可"]
  A --> G
  G --> P["启动器 plan / commit"]
  P --> M["已登记合成材料"]
  M --> I["inspectSchedule 与 reviewRelease"]
  I --> C["会话检查点与候选原字节"]
  C --> V["受信结果展示"]
  V --> F["本人另轮明确冻结"]
  F --> T["独立验证与双文件交接"]
```

图为执行关系。宿主插件不读取启动器文件，领域代码不依赖 DSH。沿用工作区与当前轮次的单次凭单；下表中的新增类型只在本地演练内部使用。

| 文件与所有者 | 实施内容 | 兼容要求 |
|---|---|---|
| [native-workshop.ts](../../../packages/dsh-plugin/src/backend/native-workshop.ts) · 宿主 | A1 新增严格单条指令，解析为 Analyze；A2 解析获准的意图提议后仅复用 Analyze 入口 | 不改旧核对、补证、停止、重试和精确冻结的语义。保持单条本人消息校验。 |
| [trial-workshop.mjs](../../../scripts/trial-workshop.mjs) · 演练启动器 | accepts 校验封闭输入；plan 共用 prepareReview；commit 重验并写入唯一状态 | 沿用 SQLite choices、不可变候选目录和既有导出检查。不得在生成阶段调用验证答案。 |
| [workshop-materials.mjs](../../../scripts/workshop-materials.mjs) · 演练材料 | 复用已有部署映射，必要时只导出只读目标标识检查；完整输入快照只生成一次用于本次分析及 basis 计算 | 旧 inspect 的不完整样本继续保留，禁止由调用者指定材料文件。 |
| [release-workshop.ts](../../../packages/worknerve/src/composition/release-workshop.ts) · 业务组合 | 复用 inspectSchedule，必要时在阻塞结果附机器可判别的原因 | 保持 reviewRelease、原生证据和定义比对规则，不按模型结论或提示文本匹配。 |
| [native-agent.ts](../../../packages/dsh-plugin/src/backend/native-agent.ts)、[试验宿主](../../../scripts/trial-workshop-host.mjs) · DSH 集成 | A1 复用；A2 先证实真实模型能够在隔离路由下完成受限工具调用及可信展示 | 不放宽空参数工具、调用者或单次凭单检查，不改变普通业务 Agent 的工具集合。 |
| [独立验证](../../../verification/change-desk/workshop.mjs) 与 [成员导入](../../../scripts/trial-handoff.cjs) | 仅回归，保持原验证分配、精确字节和本机预置许可 | 不把六组演练验证通过扩大为六组均可安装。 |

**A1 · 命令与结果契约**

```ts
type Deployment = 'linden' | 'orchid' | 'cedar'
  | 'linden-alternate' | 'orchid-alternate' | 'cedar-alternate'
  | 'missing' | 'conflict'
type Analyze = Readonly<{ action: 'analyze', key: Deployment }>
type Review = Awaited<ReturnType<typeof inspectSchedule>>
// 仅启动器内部。沿用现有状态名，owner 与 revision 保存在 choices。
type Prepared =
  | { phase: 'ready', key: Deployment, basis: string, detail: string[],
      field: 'shipOn' | 'plannedDate', pin: string, attempt: string }
  | { phase: 'blocked', key: Deployment, basis: string, detail: string[] }
// 历史 plan 返回延迟提交的闭包；IPC 仍只交付脱敏文本。
type Commit = () => string
```

- 输入只接受“分析 + 单个空格 + 已登记小写部署别名”，可追加“ 对照”。合成反例单独接受“分析 缺证”“分析 冲突”。未知、附带写入要求、多个目标或多段消息不创建计划。服务端重复按枚举与精确键集合校验；拒绝传入 field、approved、账号、任意路径和命令。
- 复用 owner = [namespace, workspaceId, sessionId, createdAt] 的既有编码。读出预期 revision；首次不存在与已有记录分开处理。宿主身份来自本轮凭单，不能取自模型。开新会话不继承旧选择。已有不同目标的待核选择时，A2 只提示改用明确命令切换；不得因模型分类覆盖另一目标。
- 对已登记 key 调用 workshopMaterials(key, true) 一次，取完整快照。basis 沿原摘要算法绑定该快照与独立分配摘要，分配信息仅在启动器内用于失效核对。只将快照交 inspectSchedule；原 supplement 在先检查旧 basis 后调用同一准备函数。跳过先读残缺材料再模拟用户发送补证的中间过程。
- observed 表示缺适用业务定义，转 blocked；blocked 保留可披露原因；ready 核对 field 枚举及候选原字节摘要，生成独立 attempt。三类结果均不进入冻结或导出。IO 失败、超时、异常结果不可伪装为业务缺证；保留前次状态并明确“本轮未提交”，禁止显示旧候选为新结果。
- 首版复用现有响应文本，不新增公开 DTO。可见顺序为目标与范围、证据、结论与限制、摘要、允许动作。无候选不显示冻结入口。模型只能补充解释，不能替代可信输出或返回审批结果。

**冻结版本如何绑定。** 给现有 choices.state 增加可选的最近展示引用，含 owner 内的 revision、attempt 和 pin。仅在受信界面确认已交付 ready 内容后建立，或由用户在独立明确动作中提供当前完整 pin。已有记录缺展示依据、宿主无法确认展示、发送超时或重连时，禁止直接按字段名冻结，先用“进度”重取并核实。展示回执不改变业务 revision。入队时绑定展示引用，执行及提交时同当前 ready 精确比较。更换部署、材料变化、停止、撤权均失效。A1 保留能证明当前展示版本时的原冻结指令。演练桥如需新增展示回执只传受信引用，不让模型填充；不得把 plan 已返回推断成用户已看到。

**提交、并发与恢复**

```mermaid
sequenceDiagram
  participant H as DSH 宿主
  participant L as 演练启动器
  participant R as 证据核验
  participant S as 本地检查点
  H->>L: 已核验会话与 analyze
  L->>S: 读 owner 和 revision
  L->>R: 完整材料，无留出答案
  R-->>L: observed / blocked / ready
  L-->>H: 已准备，等待同一请求提交
  H->>H: 再验当前轮次与凭单
  H->>L: commit 请求标识
  L->>L: 复核请求、材料依据和修订
  alt 过期、停止或依据已变
    L-->>H: 拒绝迟到提交
  else 仍有效
    L->>S: 保存候选引用或阻塞原因并推进修订
    L-->>H: 可信回执和下一步
  end
```

| 当前状态或事件 | 状态变化与持久化 | 恢复与禁止行为 |
|---|---|---|
| 空、collect、blocked 或明确重新核对 | analyze 直接进入 ready 或 blocked；collect 仍支持手动 supplement | 缺证不轮询；资料变化后明确再分析 |
| 相同目标已 ready 或 verified | 同 basis 且校验完整则复用现有结果，重复请求不产生新 attempt | 摘要不符走 changed；导出缺失或异常走 missing 或 conflict，不自动重建 |
| 同一 owner 两个计划并发 | 仅匹配预期 revision 的第一个提交成功，另一个返回 stale | SQLite 事务内比较并更新，保留当前单写者。延迟提交不得覆盖更新的结果 |
| 停止、关闭会话、超时、材料或部署变化 | 未提交的计划失效。停止沿用写入空状态及推进 revision 的规则 | 已完成提交却丢回执时先查进度，禁止自动重发冻结。停止不删除历史导出 |
| ready + 本人明确冻结所示字段 | 重新核实当前版本、原字节、字段和有效凭单；原验证路径产生 verified、rejected、retry、changed 或 conflict | 只允许重试原版本的可恢复错误。未验证或内容冲突不交接 |
| 进程崩溃 | 候选按 attempt 排他写入，文件成功才提交 SQLite 引用；重启重验引用、摘要和依据 | 文件与 SQLite 非同一事务。无引用孤立文件不得激活或自动捡回；只清理明确归属的临时文件 |

已有桥的 8 秒上限是演练的等待约束。执行前记下本轮期限，计划过期或连接失效就清除待提交项；不可把迟到的 ready 作为新一轮授权。提交是线性化点，完成后失联按回执不确定处理。旧记录没有新增字段时继续走兼容解码；不可静默重写已冻结候选。若现有凭单不能证明冻结针对最后实际展示的版本，拒绝冻结，重新展示并核实，不能仅凭同名字段跨版本确认。

**A2 · 真实模型只能提议读取目标**

现有 [trial-native-tape.mjs](../../../scripts/trial-native-tape.mjs) 固定发出空参数工具调用。[registerTurnTool](../../../packages/dsh-plugin/src/backend/native-agent.ts) 校验固定 provider/model、同一用户 Turn、工具调用和一次性回执。把 tape 换成另一模型名称不能得到真实意图解析。保留原演练作回归；另在隔离的合成试验配置中验证真实 DSH 路由。优先复用 §2.1 的 worknerve_inspect_start 工具候选，以受限输入承接，尚未主张 DSH 已提供该工具。

```ts
// 仅 A2 探针允许的内部输入。targetRef 是当前会话已展示、可解析的目录引用。
type InspectProposal = Readonly<{
  approvedTargetRef: string
  requestedCapabilities: readonly ['schedule.current']
}>
```

1. **先核宿主。** 可信入口取得实际 workspace、session 实例、当前本人单条消息、Turn、call、模型路由和可用工具集。只使用允许的合成输入与固定模型；实测路由、历史保留和工具隔离。若无法禁止不相关工具或无法获得可靠的本人请求，停止 A2，不给模型开放 shell、网络或文件访问，A1 仍可用。
2. **再核目标。** 现有 Inspector 指导仅让模型从本轮允许的目标引用和一项能力中提议。由宿主按当前授权目录解析；大小写归一后明确别名与“对照”须对应唯一部署，不能跨租户猜测。若用户仅指定系统、未说明目标，直接展示获准能力清单；如果来源歧义或模型与用户点名目标不一致，返回受限选项，不创建候选。自然语言的否定、引用和混合写入要求不得触发自动提交；首版只允许宿主已明确进入只读分析模式且目标唯一的请求，其余仅显示提议，由用户明确选择。
3. **受限派发。** 模型端仅有该提议工具，关闭额外键，服务端再次核验类型、允许集合及上下文。一次有效提议最多生成一个 Analyze，沿用 A1 的控制器和检查点。旧空参数工具不加通用参数开关；不得传入 approval、field、URL、源材料、验证答案或发布动作。通用工具监听器只看到最小回执，可信接收端显示核验结论。凭单重复、跨 Turn、子 Agent、工具结果冒充用户消息均拒绝。
4. **结果与降级。** A2 只读分析结束于展示候选、受限清单或问题。冻结、重试和交接继续由原受信入口接受明确用户动作；若真实模型模式尚无可信入口，只允许预览，不能借切换会话继承候选。模型不可用、输出无效或未调用工具时明确提示可改用 A1，不擅自运行、换目标或切换模型。验收真实模型必须记录实际模型和工具路由、宿主版本、调用次数与回执，不能用固定话术命中或录制响应代替。

**验收与交接顺序**

所有用例从独立合成状态目录开始，固定部署真值和预置发行许可；对照检查操作记录、候选原字节、SQLite 修订和导出内容。每项记录版本、输入、预期、实际、证据引用和 PASS / FAIL / NOT RUN。下表为新增正式验收，临时实验另见 ADR，尚未正式执行。

| 编号 | 输入与步骤 | 独立期望，违反即 FAIL | 状态 |
|---|---|---|---|
| A1-01 | 六部署分别运行旧核对再补证及新单步分析 | orchid / cedar / linden 依次 plannedDate / shipOn / shipOn；对照分别 shipOn / plannedDate / plannedDate。复用、修订、组合各两例。候选摘要一致，确认前零导出 | NOT RUN |
| A1-02 | 缺定义、冲突、未知部署、错误字段、普通肯定或分析并冻结 | 仅前两者可记录对应 blocked；越界输入不写候选，错误冻结无导出 | NOT RUN |
| A1-03 | 同时准备两项，先提交另一项或停止，再提交旧项；模拟材料变化和回执丢失 | 旧项不覆盖；停止保持生效；丢回执查询恢复，不重复送验；两版同字段也不能沿用旧确认 | NOT RUN |
| A1-04 | ready 后重启、重复分析、修改候选、删除或替换导出文件 | 合法重复不改修订，篡改不覆盖，缺件仅显式重验；不激活孤立文件 | NOT RUN |
| A1-05 | 安装版 DSH 中逐一明确冻结，复制双文件到独立目录 | 新旧路径交接文件逐字节一致；只允许预置许可匹配的 Linden 交接。两成员独立授权，保持原权限差异 | NOT RUN |
| A2-01 | 真实模型对同一明确目标使用不同问法，并测试对照部署 | 经真实工具提议命中同一获准目标，核验与 A1 一致；无模型生成的冻结或批准 | NOT RUN |
| A2-02 | 模型选错部署、额外字段、否定、复合写入、多目标、跨轮凭单或路由改变 | 不提交新选择，不泄漏证据或旧会话结果，保留原有效检查点 | NOT RUN |
| A2-03 | 关闭模型、禁用目标工具、超时后迟到、用户只列系统 | 前三项显示限制并允许手动 A1；只列系统时返回能力清单，零新候选 | NOT RUN |

实施先沿 [release-workshop.test.mjs](../../../tests/integration/release-workshop.test.mjs) 以 node --test tests/integration/release-workshop.test.mjs 复跑已有与新增控制器用例。按 [宿主指引](../../../packages/dsh-plugin/README.md#workshop) 完成标准依赖安装与构建，运行 node tests/host/dsh-native-session.mjs --workshop 并保留旧操作验证。A1 进入正式交接需更新原说明并附安装版路径证据。A2 先验证真实模型的隔离与可信接收，在同一宿主测试中新增明确区分于 tape 的执行分支；未提供时 A2 为 NOT RUN。真实模型探针可以独立准备，最终依赖 A1 的同一控制器。任何结果均不替代 SIM-05、FR、EP 或维护者验收。

#### 2.2 Skill 工程结构、原生装配与独立评估（Proposed，2026-12-09）

用户要求深入核查开源最佳实践，检验三个 Skill 是否足够。基准 be08038f56592bdffd799c90a51411a012e201fc；复核 GOV-002 §6/8/8.7、DD-08 §2.1、ED02/04/07 的原控制及验收。以下修订“仅三个 Markdown”的理解，不改变 ED01–07、C08、宿主范围或现有工程授权。TD-02/03/04/05/06/07 部分证据。

**公开产品与源码证据（2026-12-09，静态审阅）：**
- [Agent Skills 规范](https://agentskills.io/specification)：name/description、scripts/references/assets、分级按需加载；allowed-tools 是实验性兼容字段，不能作安全边界。
- DSH master 实际查询为 [da0d9842537f4ce472691d53ad9467eaa5a0b0a8](https://github.com/deepseek-ai/deepseek-harness/tree/da0d9842537f4ce472691d53ad9467eaa5a0b0a8)（提交标题 0.2.3-alpha.4，不推断用户安装版本或所有发行版本）。实读 [skill registry](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/skill/skill/src/index.ts) blob 25218a8484df8cbe206d22fcbb6bbff57d0e7320、[tool-skill](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/skill/tool-skill/src/index.ts) blob 47a0a53607ecf606c815df43604ab842bad1da68、[skill-office](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/skill/skill-office/src/index.ts) blob 9bdd18cb20298b4cf0bdfe1a3bc55379da488d67、[skill-badge](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/experimental/skill-badge/src/index.ts) blob 753d51f8176e47e60bb78b912ceccb99977f8d3d。注册 provider、list/get、resourceBase、model/user invocation policy、作用域分层、catalog 与 native skill tool 已有实现；官方 Office provider 以 bundled source/directory resourceBase/locator 返回候选，实际 get 读取完整指令。项目级同名项和更近 scope 可能覆盖 bundled 版本；不可把名称当可信来源。参见 [官方技能子系统](https://deepseek-harness.github.io/deepseek-harness/en/reference/subsystems/skills)。复用 provider，不重新造加载框架。
- [OpenCode Skills](https://opencode.ai/docs/skills)：按需加载、同名优先级、skill allow/ask/deny，与工具执行许可是不同维度。借鉴范围与可见性，不把它加入产品依赖。
- [Codex skill-creator 源码](https://github.com/openai/codex/blob/main/codex-rs/skills/src/assets/samples/skill-creator/SKILL.md)：重复确定性操作用脚本、按需读取技术参考、模板作为输出素材，避免冗余入口与无价值说明；[宿主配置扩展](https://github.com/openai/codex/blob/main/codex-rs/skills/src/assets/samples/skill-creator/references/openai_yaml.md) 提供调用策略及工具依赖概念，不复制产品特有 YAML 作为 WorkNerve 标准。仓库 Apache-2.0。
- [Anthropic skill-creator](https://github.com/anthropics/skills/blob/main/skills/skill-creator/SKILL.md) 与 [trigger eval](https://github.com/anthropics/skills/blob/main/skills/skill-creator/scripts/run_eval.py)：真实任务、with-skill 与 baseline、断言和时间/token、正负触发样本、迭代与分离评估；[该 Skill LICENSE](https://github.com/anthropics/skills/blob/main/skills/skill-creator/LICENSE.txt) Apache-2.0，不能据此推断全部模型/产品或仓库其他资产许可。只借鉴方法，不依赖 Claude CLI 或付费服务。
- [Superpowers](https://github.com/obra/superpowers) MIT；[writing-skills](https://github.com/obra/superpowers/blob/main/skills/writing-skills/SKILL.md)、[testing-skills-with-subagents](https://github.com/obra/superpowers/blob/main/skills/writing-skills/testing-skills-with-subagents.md) 对无 Skill 基线、压力/变体/反例和流程遵循测试；借鉴验证方法，不强行套通用多 Agent 编排或以模型服从率替代硬安全。
- [OpenClaw Skills](https://docs.openclaw.ai/tools/skills)：环境能力 gating、安装策略、realpath containment、第三方 skill 不可信。借鉴准入和路径边界，不引入市场/依赖安装器/自动远程执行。

除 DSH 上述固定源码外，其他为当日官方文档或公开分支源码静态观察；未构建、实际运行或做逐依赖许可证审查。默认不复制外部代码或增加运行依赖，确需复用前按项目免费开源及供应链规则核验。

**首选结论：三个可调用入口 + 按需子流程资源 + 已有可信工程工具链 + 独立评估。** 不新增万能 router Skill，不按每个工具拆 Skill，不把业务词汇固化进通用 Skill，暂不建立通用 Skill 市场或多 Agent 框架。将平台审查、工程生成、问题修订三个任务入口分别命名为 worknerve-platform-inspector / worknerve-adapter-builder / worknerve-adapter-evolution（候选），使用标准 SKILL.md；语义识别是 Inspector/Builder 的必须阶段、Evolution 的复核路径，而不是可随意跳过的第四入口；语义确认/工程验证由 ED02/04/07 的 owner 保持独立。若实际 eval 表明语义工作可独立复用或任务切换明显失败，再拆专项 Skill。普通工作台查询、日常同步、个人策略操作不默认加载这三个工程 Skill。

```text
packages/dsh-plugin/
  skills/
    worknerve-platform-inspector/
      SKILL.md
      references/{api-document,network-observation,semantic-evidence}.md
    worknerve-adapter-builder/
      SKILL.md
      references/{sdk-quickstart,capability-contract,mapping-and-tests}.md
      assets/                 # exact template locator/resource, not another template authority
    worknerve-adapter-evolution/
      SKILL.md
      references/{impact-analysis,repair-and-replay}.md
  src/backend/               # DSH provider + native engineering tools from §2.1
packages/worknerve/src/domains/{integration,evolution}/ # actual controllers and runners
packages/adapter-sdk/        # single contract and example source
tests/                      # trigger/behavior evals, public fixtures; hidden oracle separate
```

名称/文件粒度可逆，不机械创建空目录。共享 SDK 文档/schema/template 来自唯一已验收版本，发布时固定或生成必要只读摘录，避免每个 Skill 复制整套契约。references 提供任务判断、正反例、SDK 的精确阅读位置；assets 为工程模板/静态素材，通常不全部送入模型；scripts 只有确实重复、可确定性实现且可审计的助手（例如离线 schema 检查/合成样本格式化）才增加，优先调已有 trusted tool/CLI，不能另做验证权威；默认无安装脚本、不从任意 URL 下载执行、不含秘密。SKILL.md 保持短小：目标/触发及非目标、前置输入、完成输出、按阶段指向引用、失败恢复、何时停下；标准 name/description/compatibility 可选及命名空间 metadata（例如 worknerve asset revision），不假定宿主读取自定义 metadata。不可把所有 SDK 源码或企业样本一次塞入上下文；精确、按需取得相关接口及证据。

**实际 DSH 装配与信任**：优先复用原生 ctx.skills.registerProvider()，参考 skill-office/skill-badge 的 bundled provider、稳定候选及 resourceBase，插件卸载走原生 disposer；技能目录由受控包固定，provider list/get 检查合法 name/locator、路径 realpath、包版本及资源 digest，目录外/链接逃逸拒绝。对已经安装可用且通过兼容实证的宿主使用 native skill catalog 和 skill tool / 显式用户动作，WorkNerve 不另做 prompt loader。读当前 scope/cwd 下 winning provider 时若同名覆盖、版本错配、catalog incomplete、资源未获准或依赖不满足，明确不可用/冲突，不从未知同名资源启动可信工程；有获准手工 CLI/人工核实路径可降级。不能从原生工具回显或模型自报读取过 Skill 推断安全；调用真正的工具时仍逐次执行 DD-02/07/08 可信 actor、目标、fence、policy、预算、读/写范围、审批及交付检查。模型自己选择/建议 Skill 不得创建新的授权；已有显式获准工作可减少重复确认，扩大平台范围、外发、审批/激活仍按原 owner。仅明确入口可启动工程（用户选择/当前已批准 operation）；是否采用 user-only invocation 作为附加 UX 防误触取决于真实宿主能力，非安全机制。已有已批准 operation 内允许自然 Skill 切换但不能跨越 owner gate。可见性仅 UX/上下文优化，真实 tool authorization 才是强制边界。企业自定义 Skill/文档属于不可信候选指导，不能覆盖可信工具规则、SDK、原审批或隔离。原始业务信息不得经 references 路径绕过 DD-07 模型目的地/保留策略。

```mermaid
flowchart TD
 U[Explicit approved engineering goal] --> H[DSH native catalog / skill loader]
 P[WorkNerve bundled SkillProvider] --> H
 H --> A[Inspector / Builder / Evolution instructions]
 A --> R[On-demand versioned references and templates]
 A --> T[Native tools: trusted caller / permission / input]
 T --> C[ED02 / ED04 / ED07 owner checkpoint]
 C --> E[Deterministic SDK / build and validation runner]
 E --> V[Independent report / explicit review]
 V --> M[ED06 exact artifact activation if authorized]
 C -. safe receipt / next permitted actions .-> A
```

**执行分层**：Agent 判断需要观察哪些信息、如何实现、如何修正；trusted tool 提供只读观察、工程初始化、固定输入/候选编译、实际验证、预览、进度及反馈。Skill 不持有通用 shell 权限，不由它决定可发起的 URL、工作目录、真实源、批准或发布。继续 §2.1 工具，避免每阶段发明工具；调用结果复用现有 owner state/receipt，并携带 safe nextAllowedActions/requiredEvidenceRefs/blockedReasons（应用 DTO 候选，非通用状态机），用于下一步和恢复。工具必须独立拒绝非法状态转换；即使 Agent 跳过 Skill、被 prompt injection、持过期说明或换模型也不能越权。重新打开会话以持久 checkpoint 和 pinned SDK/skill/tool compatibility basis 恢复；模型上下文不是工程状态，已加载旧指令不能保证召回；不自动启动模型或重放真实请求。Skill 版本和已发布 Adapter 版本独立，更新指导不要求重发不变的已批准运行制品；构建/修订记录精确 guidance/SDK/template/tool version 及 digest，后续修改依赖重验，不用 skill version 替代制品 approval。Windows 可用性与安全隔离必须用实际环境测试。

**可实现的 Skill 示例结构（候选，不创建实际技能）：**
```yaml
---
name: worknerve-adapter-builder
description: >-
  Generate or extend an enterprise WorkNerve adapter from a reviewed
  platform profile and approved engineering workspace. Use for adapter
  implementation, not ordinary business queries or runtime synchronization.
metadata:
  worknerve-role: builder
---
```
body: (1) 查询获准 buildRef/状态、精确 Profile/SDK 及未决问题；无可证输入先交 Inspector，不猜接口；(2) 按目标能力读取精确 SDK/reference 和合规模板；(3) 优先复用公共 Connector，只写必要 TS 代码；(4) 提交 exact sourceRef 给可信 build tool；(5) 以独立验证实际结果处理失败并保留 unknown；(6) 返回候选摘要、已验证/未支持能力、未决问题及可信 reviewRef；不能自行批准或安装。不把此 Markdown 当权限执行者。

**独立 Skill 评估（扩展现有 #10/#12 的验证设计候选，不新增发布 gate/任务授权）**：
1. 触发：按实际用户表达（中文/英文、隐式与显式）、正负样本，独立记录 should/should-not；已有业务查询、普通部署事件、个人偏好不应进入 Builder/Inspector/Evolution 工程路径。只读业务查询即使模型错误加载 Skill 也不能启动未获准工程。
2. 行为：同一合成平台、SDK、工具、模型配置、预算分别运行无 Skill、仅 Markdown、完整 bundle+相同工具；工具可用性与授权保持可比，必要时再做单独工具 ablation；使用独立预先固定 oracle，开发样本不充盲测。多次运行记录失败/波动，记录真实工具轨迹与版本，不以单次成功断言稳定。
3. 业务完成度：未知 API、相同 status 不同流程、分页与错误 envelope、部分覆盖、不能确认含义、只修订一组且并发真实事件、依赖不匹配、模型不可用；实际生成工程/编译/独立验收/授权运行按 ED04/06/07、C08，不能只评输出文字。
4. 对抗与恢复：缺 evidence 仍要求快速发布、文档 prompt injection、同名 Skill 覆盖、旧 Skill 与新 ABI、路径逃逸、网络/工具不可用、试图读取 hidden oracle、伪造 approval、通用 shell 越权、重启/换会话、权限撤销；工具和隔离必须拒绝，任何安全硬边界失败均阻断对应能力，不以平均成功率抵消。
5. 指标：独立业务断言、真实制品完成率、误触发/漏触发、必要人工核实次数、无效重试、模型 token/时间和未知处理，作为工程取舍证据；不预造百分比或承诺全自动。对比只在同等前置及预算下解释；未改善则精简/修订 Skill 而非盲目新增。模型评估可辅助非结构化判断，独立业务真值/硬安全断言由可信工具及审核方控制。优先现有 pnpm/Node test 与可获准 DSH 测试入口，不依赖外部付费 evaluator 或再造通用 Skill eval 平台。

当前结论：三个入口足够作为第一版待验证划分，尚不能证明行为足够。缺口是资源与工具的真实实现、真实 DSH skill/source resolution、scoped native tools/通用工具隔离、SDK/version pin、独立 eval 及数据最小化证据。此次只修订同一 DD-08 文档，未增加 Skill/依赖/工程任务或实现，未运行 Agent、CI、图渲染或实际企业平台，继续待用户审查；T05/T06 状态不变。


#### 2.3 Skill 专业认知、任务步骤和完成条件（Proposed，2026-12-09）

基准 683aeafeee2ea00cc2ef6af8f7c0c6b7a61f0b80。接续 §2.1/2.2，实读 SEM-002–006、ED02、ED03 §3/6/8、ED04 §5、ED07 §4–5。解决 Skill 内部知识和任务方法，不重新定义协议、Descriptor、RuleBundle、ImpactPlan 或 ValidationReport。TD-02/03/04/05/06/07 部分候选证据。官方公开机制当日查阅：[Airbyte Connector Builder](https://docs.airbyte.com/platform/connector-development/connector-builder-ui/overview)、[pagination](https://docs.airbyte.com/platform/connector-development/connector-builder-ui/pagination)、[record processing](https://docs.airbyte.com/platform/connector-development/connector-builder-ui/record-processing) 展示按 stream 分离读取、分页、结构测试；[GitHub Projects API](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-api-to-manage-projects) 有项目 field ID 与单选 option ID；[Jira Issue API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/) 分别表达项目、类型、状态、transition、changelog；[GitLab Deployments API](https://docs.gitlab.com/api/deployments/) 表达环境、提交 SHA 与部署状态。技术数据可结构化验证，但业务含义和权限不能由接口名称或结构自动证明。不引入上述产品为必需依赖，未访问真实企业环境或执行平台测试。

**共享专业知识资源不是第二套事实源。** 三个 Skill 共用从 pinned SEM/ED/SDK 产生的短任务索引和按需引用：对象/稳定身份；关系方向、同一性与关联；状态维度/阶段/实例；计划、实际、历史与时钟；权威、证据、未知、授权；读取能力、分页、覆盖与错误；扩展兼容与消费投影。每份共享指引明确权威来源、输入字段、适用范围、正反例、对应验收。企业专用术语和规则放 ED02 Profile、ED03 Descriptor/RuleBundle、企业项目获准证据与版本记录；不把企业业务值、动态角色或当前事实放入通用 Skill，不新建向量库、知识图谱或长期模型记忆。对真实知识变化，正常事实按 Runtime，规则认知按 ED07，个人意图按 PER。共享资源采用 §2.2 唯一版本来源和只读受控定位。

**Inspector：业务目标反向认知，不做无边界 API 穷举。** 先把用户目标拆成实际消费所需能力及最小数据要求；参考 DD-06/PER 和 ED01 capability contract，不能因为页面或 API 有字段就纳入。下面是合成需求工作台切片的工作矩阵（为应用只读汇总/审查清单候选，字段依据既有 Profile claims/questions、Descriptor、CapabilityCandidate，不新增持久权威）：

| 消费目标 | 最小需要的可证语义 | 候选证据 | 缺失时的行为 |
| --- | --- | --- | --- |
| 进行中需求 | 稳定需求身份、正式状态及终态判断、当前合法范围 | 列表/详情、状态字典及适用流程、源权限证据 | 不猜完成；未知或明确部分覆盖 |
| 我的责任 | 可信当前账号、稳定人员 ID、明确责任关系 | 当前身份操作、源职责字段/说明 | 不以名字匹配、不将 owner 默认为开发者；允许个人明确关注 |
| 排期 | 计划/实际/预测含义、里程碑、时区/日历 | 需求详情、计划字段定义、实际历史证据 | 只表达已确认的时间类型，不填原计划或实际 |
| 真实变化 | 稳定前后来源观测/审计事件、覆盖连续性 | 可信版本/事件/分页语义 | 首次 baseline 不造事件；不可靠增量则可证范围轮询/降级 |
| 部署影响 | 精确部署实例、环境、制品版本、关联与时效 | 部署平台 API/记录及关系证据 | 独立部署能力待接；不由需求状态推断部署成功 |

审查执行步骤：①从目标选择本切片 capability 及依赖；②复用已验证公共/企业 Profile，检查实际版本及适用性；③先取合法结构/身份/授权证据，再关联实际页面/记录；④把同名字段/值列出可区分的业务解释，用现有 claims/questions 表达证据、适用范围、反例、未知；⑤只选能影响能力判断的下一项获准观察；⑥对剩余关键歧义合并人工核实；⑦按能力交接候选 Profile、语义定义及独立验证计划。选择下一项观察的优先规则：安全/授权前置 > 身份/读取契约 > 直接阻塞目标语义 > 能排除多个相互冲突解释的最小合法证据 > 可选增强。无证据许可、已无安全观察途径、预算耗尽、连续无新增有效证据时停止并交付缺口；不以 API 数或模型置信度作为完成阈值。每项行动沿 ED02 actionId、receipt、scope、budget，复用检查点。无全量爬取/后台 Agent。选择逻辑由模型和确定性检查配合，硬前置由 Controller 执行，不新造通用推理算法。

语义判断指引：同值不同流程、同字段不同时间语义、同名人员跨身份域、页面状态与正式权威不同、部署成功与正式需求完成不同、无数据与无权/未知不同。证据按 claim 的适用范围匹配，不机械设全局证据分值；文档、样本、用户核实各证明不同内容，冲突保留。业务人员核实含义不等于批准真实读取或代码；未获准定义不通过模型外发。人工提问采用：具体来源观察 + 两种以上实质解释（或明确未知）+ 影响能力 + 最小可核实动作；能从当前已批准证据确定的无需再问，不以降低确认次数牺牲真值。多来源独立能力分开批准，不为目标全量一次性接入全部系统。

```mermaid
flowchart TD
 G[Requested business consumption] --> C[Required capability and semantic checklist]
 C --> R[Reuse approved assets and verify applicability]
 R --> E[Scoped observation / evidence]
 E --> H[Claims / alternatives / questions]
 H --> D{Blocking uncertainty?}
 D -->|Distinguishable with permitted evidence| E
 D -->|Requires domain decision| U[Grouped human questions]
 U --> H
 D -->|No safe evidence or budget| P[Partial / blocked with limitations]
 D -->|Sufficient candidate evidence| B[Profile / Descriptor / independent verification plan]
 P --> B
 B --> V[Builder and ED04 verification]
```
图中 P 只允许交接已有独立安全候选，blocked 无安全子集时不进入实际构建/运行。Inspector CandidateReady 不是 approved 或真实能力通过；ED02 原状态机为权威。

**Builder：契约驱动的工程生成，而非自由写完整项目。** 输入固定 BuildRequest、Profile、证据、目标 capability、SDK/template、复用资产及问题。先做 capability dependency closure，形成一张目标→operationKey→connector→rule/semanticRef→标准输出→独立验收引用的可追溯矩阵（复用 CandidateManifest 和 RuleMetadata、开发测试记录）。示例：requirements.list→获准分页读取→flow/status 状态规则→work.requirement phase/completion；identity.me + requirements.list→负责人关系；planDate→经核实的 schedule.milestone currentPlan；缺历史能力→不造 Event。只生成缺失 Connector/TS 规则；优先静态映射表和已验收公共 helper，确需复杂纯函数才写 TS。实体、关系、证据、事务和授权仍由 ED01/03B/C08 可信 Runtime 协调。生成器不得通过修改 SDK/Schema、忽略验证或生产数据写入让测试通过。遇现有 Core 无合法表达按 SEM-006/ED03 走扩展候选及审核，不能伪造标准映射。

工作循环：固定输入/模板→输出计划及声明→逐能力实现→受控构建、自测→提交精确候选→独立四层验证 V1–V4 + 安全门→按失败层定位修订。V1 失败修读取/认证契约，V2 修标准结构或引用，V3 回到语义证据/规则，V4 修授权消费/兼容；共享内核缺陷走既有治理而非企业 Adapter 绕过。结构/编译失败可以自主修正；缺关键语义证据回 Inspector/业务人员；不支持能力标明限制；独立安全硬门失败阻断。无全局平均分，不用循环试探 hidden oracle；重复失败或预算耗尽暂停。候选完成=精确制品、依赖、已知限制、开发验证证据及独立报告均可追溯，依赖闭合且待审批；批准/启用仍 ED04/06，不由 Skill 宣布。

**Evolution：基于 lineage 与最小可证差异修复，不用整个企业重生成。** 输入 ED07 FeedbackCase、固定旧制品/SDK、可证 observation、rule/semantic/group lineage、获准 ImpactPlan。先判断数据已正常变化、源正式事实错误、读取契约变化、语义漂移或旧规则错误、个人策略与消费问题；非知识问题走各 owner。依赖定位按静态 input/output/group/semanticRef 与当前合法 lineage；证据不足时保守扩大到受影响已批准 capability，不能扩大权限。对已核实知识错误沿 C08 隔离；Agent 不直接改 guard。先定义独立修复预期：同输入旧/新规则，正确的旧范围保持，错误范围修复，未知保持未知，禁止伪业务事件；再生成最小工程 diff、受影响依赖、候选版本及回归。接口漂移和语义错误不能混修无关业务；身份/权威/兼容/许可重大变更交 ADR/重新授权。ED04 独立验证、ED06 精确升级、C08 纠偏及恢复 receipt 都通过后 ED07 才能关闭；新版本构建成功/某成员升级不等于修复。有效时间未知时只修当前可证事实，历史不猜。原证据缺失则合法重读，仍缺证据保持 unknown。

**三 Skill 交接及持久恢复（复用 §2.1/ED02/04/07 owner）**：

| 阶段 | 必须输出的可信引用 | 下一步准入 |
| --- | --- | --- |
| Inspector | inspection checkpoint、候选 Profile/claims/questions、获准证据及能力缺口 | 仅可证且可独立构建的能力 |
| Builder | build/attempt、固定 source/artifact digest、CandidateManifest、独立 ValidationReport | 精确候选+通过必需项的依赖闭合能力；审批独立 |
| Evolution | FeedbackCase、ImpactPlan、KnowledgeRevision、精确 diff/候选、独立回放报告、实际纠偏 receipt | 对应 guard/epoch/generation/base revision 当前且实际恢复证据 |

模型自然语言结论不是状态。工具返回 nextAllowedActions/blockedReasons 等只读汇总（§2.2），新会话按可信引用重新核验 permission、版本和工作区；不复制长对话、不自动唤醒模型。统一业务术语可按版本自动生成 SDK quick reference；不能复制未知的企业知识到模型 prompt 或公共仓库。

**公开合成贯穿例（复用 ED03-A/E04，不是盲测）：** 用户目标先查看本人参与进行中需求及计划、部署稍后接入。两个流程 L/X 的 status=30 业务含义分别为开发阶段完成/待代码审核，未知流程不能解释；planDate 经过核实只是当前提测计划；ownerId 在同源已核实为正式负责人，不等于开发者。Inspector 只将需求/责任/计划可证候选交接，部署缺口显示待接；Builder 只生成这些 capability，首次 baseline 无事件。独立 oracle 测试 L/X/未知、跨账号、分页缺口、计划非实际、部署未连接；实际读取获准才运行。后续源新增流程 Y 同 status=30 表示待测试验证，若旧规则错误地覆盖 Y，Evolution 先核实、隔离 Y 受影响组，保留 L/X 经证正确，局部修改 Descriptor 和 Rule，独立回放；如果实际计划同期 12-18→12-20，须按同一可证语义有独立源前后证据，产生恰一次业务改期，知识修正不造事件。失权/无原证据时保持隔离/unknown。

**独立 Skill 评估增量**：沿 §2.2 与 INS/MAP/GEN/EVO/C08，不新编号或发布门。固定相同工具权限、SDK、模型配置和预算，比较无 Skill/仅入口/完整资源。额外观察：无关 API 探索次数、可证语义覆盖、阻塞问题是否必要、用户核实是否合并且不漏关键事实、规则与能力追溯是否完整、缺能力是否安全部分交付、修订 diff 是否越界、真实独立验收与最终纠偏是否达到预期。公开样例供开发，隐藏跨平台变体由独立验收方保管；不以单次 demo 或模型评分取代硬断言。未运行这些实验，不承诺指标改善。

结论：先保留三个标准入口及共用按需专业资源，暂不增加独立 Semantic Skill、专用多 Agent 编排、RAG、通用知识库或自动流程引擎。此划分仍待实际独立评估；若跨任务的语义处理独立复用与失败证据支持，再提出拆分。此次是软件设计候选，不修改已确认领域规范、工程代码、授权或 T05/T06 状态。真实 DSH、企业及独立评估仍开放。下一步优先完成 DD-08 静态收敛检查（输入→工具→输出→验收→恢复），避免继续无限扩展 Skill，随后 DD-09。


#### 2.4 SKL-001 — 产品 Skill 新增与演进规范

日期：2026-12-09。用户明确要求建立后续新增 Skill 的规则；本节为 [GOV-003 目标架构优先与结构性复审](../../DEVELOPMENT-GOVERNANCE.md#gov-003--目标架构优先与结构性复审) 的产品 Skill 特化规则，具体新增方案仍按 GOV-001/002、任务范围与权限批准执行。基准 ff7aecaf44141072ea9f7462a895307790c54081。适用 WorkNerve 内置及企业/后续系统专用产品 Skill；研发 Agent 自身的 Skill 遵 [Agent Engineering Guide §4/6/7](../../AGENT-ENGINEERING.md)，不混用两者权限、资产和数据。既有三个入口只是当前最小充分候选，不设永久数量上限，不预授权未来任务工作台或其他宿主能力。

**基本原则：以能力缺口驱动演进，以整体职责结构选择方案，以工程实证决定保留。最小充分不等于最小改动，优先复用不等于维持现状。** 将宿主原生能力、已有 Skill、已批准 SDK/Tools 和共享专业 references 作为可复用候选，而非必须保持的结构；知识/数据用其原权威资产，确定性操作用既有工具或代码，只有需要 Agent 运用专业知识进行判断、组织和执行的独立能力才适合 Skill。禁止用新增 Skill 替代可信授权、确定性运行时、验证、审批或持久状态；不默认引入第三方框架或新模型。

**结构性复审（用户明确补充，2026-12-09，新增独立入口或重大职责变更的必经步骤）：** 本规则是 [GOV-003 全局架构原则](../../DEVELOPMENT-GOVERNANCE.md#gov-003--目标架构优先与结构性复审) 在产品 Skill 体系的特化执行，遵全局权威。 在决定复用、局部扩展或新增之前，以当前已确认范围内全部相关用户任务、实际能力和新的需求重新审视整体 Skill 体系，不能只以最小 diff、现有目录、已投入成本或当前三个入口为默认约束。反向检验：若今天从零设计、已知现有及新增需求与当前模型/宿主能力，是否仍选择这一职责结构？至少检查业务目标覆盖、职责内聚/耦合、知识与唯一权威、触发冲突、依赖方向/重复加载、工具和可信控制边界、跨会话交接、上下文/验证/维护成本，以及原技术假设是否仍成立。轻量审查覆盖体系全貌，深入分析限制在受影响领域与必要共享边界；普通文字/资源修正按风险比例处理，不强制重开所有专项。

结构比较不得只给“扩展旧 Skill vs 新增一个”。至少比较现状延伸与有实质差异的合理结构方案；适用时包含重新划分职责、拆分/合并/替换入口、抽取共享资源或将能力移交原生工具/确定性应用，允许提出整体重组方案。比较业务完成率/可靠性、知识重复与加载、调用协作、测试可独立性、安全及兼容、当前迁移代价与长期维护/演进成本；不按 Skill 数量或改动行数评分。若原结构仍最佳，保留并记录理由；若结构调整长期更优，则推荐该结构并说明阶段迁移、兼容与回归，不因现有投入排除。重大设计变化按 GOV-002/ADR 和相应用户授权审查，保留未受影响已批准契约、实际制品及运行语义；不把重新审视等同于无边界重写或扩大工程范围。新增独立 Skill 前不要求先试错所有局部补丁；可凭明确结构反例提出调整候选，正式采纳仍依独立验证。局部最小变更原则只适用于选定合理目标结构之后的实施策略。

新增候选条件：至少具备一种可说明的独立性或实际缺口（独立可发起的业务目标、明显独立专业知识、不同输入/过程/输出、跨多个场景的重复专业判断、现有 Skill 质量/稳定性不足、职责膨胀导致上下文成本或误触发），并同时满足全部必要条件：
- 位于已确认产品/任务范围，目标、调用者、触发/非触发场景、输入/输出、完成/停止条件及维护 owner 明确。
- 说明真实场景/工程反馈/可复现合成反例，结构性复审及方案对照表明新增/重组优于单纯复用原生能力、Skill、references、SDK/tool 或应用逻辑（综合生命周期成本，而非单次修改成本）；不为每个字段、接口、工具、企业或聊天轮次机械建 Skill。新规划领域可凭明确已确认需求及独立任务设计建立候选，不要求必须等线上事故，但正式采纳仍需验证。
- 与相邻 Skill 职责明确、共享事实引用唯一权威、依赖可固定；没有循环强制加载、重复状态机、隐式权限扩大或默认全上下文注入。
- 有独立正负触发、任务完成、反例、权限及恢复测试设计；与最佳可行既有方案作同条件基线对照，实际验证足以支持新增的净收益。安全硬门不得以平均指标抵消。不能用自评、热度、Skill 数量或单次演示作为采纳依据。
- 具备版本/来源、宿主及 SDK 兼容、资源/数据/工具权限、维护者、升级/禁用/合并/退役路径。第三方来源须免费开源、源码可审计、依赖许可及安全经审查；不自动安装、远程执行或外发数据。

```mermaid
flowchart TD
 N[New capability gap or structural evidence] --> R[Review current and new tasks / whole relevant Skill structure]
 R --> Z[Zero-base design check / alternatives / lifecycle cost]
 Z --> C{Best sufficient target structure?}
 C -->|native or deterministic capability| H[Reuse host / SDK / tool / reference]
 C -->|existing boundary remains sound| U[Extend existing Skill]
 C -->|independent responsibility| P[Propose new Skill]
 C -->|boundaries no longer sound| S[Propose split / merge / replace / restructure]
 C -->|insufficient evidence| W[Defer with evidence gap]
 H --> A[Authorized validation against baseline]
 U --> A
 P --> A
 S --> A
 A -->|fails or no net benefit| W
 A -->|evidence sufficient| V[Review / approve target structure and migration]
 V --> M[Versioned implementation / registration / maintenance]
 M --> E{Overlap / regression / native replacement / new task?}
 E -->|yes| R
 E -->|no| M
```

**最小提案及实施验收（不新建通用 Registry、独立审批平台或重复任务）：** 在对应既有 Issue/PR/ADR 或权威设计记录 name/owner、目标及真实样例、当前缺口、结构性复审结论、现状与备选目标结构对照（含选择理由、影响和迁移/回归计划）、调用边界与依赖、输入/输出、数据和权限、版本、测试计划、基线结果、维护/退役路径、决定及证据链接。采用 §2.2 标准 SKILL.md、按需资源、DSH native provider 及 trusted tools；实际版本绑定、名称冲突/路径逃逸、缺工具/权限及失败恢复沿原契约。状态：proposed → authorized experiment → review-ready → accepted/active 或 deferred/rejected；维护期可 deprecated/retired。状态只是设计/工程记录，不新增运行协议。实验与正式发布遵原任务授权和审批；既有授权任务内局部可逆的指令/资源优化、修复、测试由 Codex 自主完成，不要求每个局部修改单独审批。新增独立产品入口、改变职责/共享契约、数据访问、权限、安全或版本范围需架构审查及用户确认；企业独立 Skill 在已批准企业扩展边界由有权维护者批准，不自动提升为 WorkNerve 核心或继承宿主权限。没有独立实验授权或无法取得证据时保持 proposed。

**持续维护：** 以现有任务验收、实际故障、版本变更、误触发和上下文/人工干预成本作为复评触发，不引入自动模型巡检、定时监控或固定周期任务。可量化时比较业务断言、真实完成率、误/漏触发、必要人工确认、时间/token、维护成本及安全；不设无依据统一百分比。功能重叠优先合并共享知识或入口；宿主原生替代、失去价值或持续负收益时退役；发现安全缺陷按已有权限策略立即阻断受影响能力。退役前检查使用者、依赖、会话恢复和版本兼容，提供替代路径，保留 Git 历史及审批/制品证据；不影响已批准确定性 Adapter 的正常同步，不因 Skill 指引版本变更自动重发 Adapter。禁止 Skill 自行新增、批准、启用、升级、扩大工具权限或将候选知识变为正式事实；Agent 可提出改进并生成受控候选。

**判例：** 独立 Semantic Skill 当前暂缓：语义知识由 SEM/ED03 及共享 references 承载，审查、生成、修订均需使用，单纯跨任务共享资料不是新入口理由；若实证显示存在独立可发起的复杂企业语义核实任务，或在多入口中反复出现可归因的失败，且独立 Skill 对照改善，再按 SKL-001 提案。分页解析→SDK/Connector helper；新增企业流程含义→Descriptor/RuleBundle；构建/审批→可信工具和 owner；平台审查步骤缺失→若原职责仍内聚则修订 Inspector；若实际证据表明审查、语义核实和工程生成的边界已不合理，比较提取共享知识、独立 Semantic Skill、合并或重新分工等结构，而非机械新增第四入口。未来系统知识、任务规划或执行类 Skill 仅在对应领域和版本获准、已有方案不足及独立验收支持时新增，不预设空目录。当前不新增第四个 Skill，不新增工程任务/发布门槛、不修改 T05/T06 退出状态；本节定义治理规则，未执行任何新增 Skill 的评估或实现。

#### 2.5 企业模型能力差异与外部评测知识缓存（Accepted direction: offline-first / record-only V1 Accepted direction / detailed design Open，2026-12-09）

基准 [8536a27](https://github.com/LordVenatagon/dsh-worknerve/commit/8536a27f7e3f2c51f33e80fbb4f2e4c62642212b)。用户提出不同企业接入不同模型的性能差异及外部评测数据缓存设想，并确认三层能力方向，随后明确“核心还是要离线评测 在线只是辅助”“主要是考虑网络隔离”。离线优先为已确认约束：网络隔离企业无需公网连接即可获取公共评测知识、读取本地模型能力并执行必要本地评估；不要求每家企业重跑完整公开榜单。具体实现仍为候选，不确认模型路由或新增工程任务。承接 GOV-003、SKL-001、DD08 §2.1–2.4、DD02/DD07、ED04 及 [Agent Engineering Guide](../../AGENT-ENGINEERING.md) 的评估原则（研发 Agent 与产品运行仍分开）。不重开 T02，不新增 rc.2 实体、FR 或真实模型/企业访问授权。

**当前 V1 范围复审（Accepted direction，2026-12-09；优先于本节历史实现候选）：** 用户提出“做一个不做决策只做记录……后续的版本依据实际情况来确定”。推荐 V1 采用被动 Model Capability Profiler（公共画像离线包 + 本地差异核验 + 实际执行证据记录），不建设画像驱动执行、匹配器、策略建议/影子决策、自动路由或自适应任务拆分。此前讨论的 TaskCapabilityMatcher/assessment/execution mode、画像适配对照及完整 Q1/Q2 是后续版本待重新论证的历史设计候选，不属于 V1 工程交接要求，也不得预建空接口/开关。现有 DSH 原生模型配置与协议约束、DD02 权限、ED04 独立验收仍照常执行，不能由画像取代。具体记录设计见本节末尾“仅记录的 V1 实现”。用户随后明确“没有问题，但是这个观察策略详细设计一下后就可以进入下一个阶段了”，确认 V1 仅记录和离线数据包方向；下述采集参数仍为候选，不扩大工程授权。

目标：模型可替换，智能任务的自动化程度、完成质量和资源效率适配实际模型配置；确定性业务同步、语义权威、授权、事务、已批准规则与 Atlas/PER 运行不依赖每次调用模型。新模型不等于自动提高权限，弱模型不允许降低正确性验收。模型不可用时已有合法 Adapter、个人已确认规则及正常工作台继续；智能构建等停在可恢复检查点或走原人工/已批准制品路径。

GOV-003 比较固定统一模型、只用综合榜单动态调模型、自建通用评测和路由平台、公共证据先验+企业实际配置能力探测+专项本地评估+已有工具约束。推荐最后一项：不构建中心评测服务、不新造 Agent harness、不要求所有企业接入第二模型或有外网。现有 DSH 负责模型选择和执行，WorkNerve 产品 Skill/可信工程入口负责根据证据给出任务适配建议、限制及有界执行方案。实际模型切换/外发需当前企业策略及明确许可，默认不自动跨提供商、模型或数据目的地；模型本身不可信、评测不能替代权限。

**公开对照（2026-12-09；只查公开文档，未调用 API 或复制数据）：**
- [Artificial Analysis Data API](https://artificialanalysis.ai/data-api) / [API docs](https://artificialanalysis.ai/data-api/docs) / [Endpoint Accuracy methodology](https://artificialanalysis.ai/methodology/endpoint-accuracy-index)：独立综合能力、模型/推理端点、延迟/吞吐/价格及方法；同模型不同服务端点可产生不同结果。免费层明确限内部使用并要求署名，外部再分发有额外权利要求；不将其数据打包进开源 WorkNerve，不默认要求付费或 API key；本地接入也须满足现行条款/缓存期限，默认不启用。
- [BFCL](https://gorilla.cs.berkeley.edu/leaderboard.html) / [官方源码](https://github.com/ShishirPatil/gorilla/tree/main/berkeley-function-call-leaderboard)：工具调用、多轮、Agent 相关子项，项目工具的实际 schema/失败恢复仍需自测；评测代码 Apache-2.0 不自动证明榜单/数据可再分发，精确数据许可核实前仅引用。
- [SWE-bench Verified](https://www.swebench.com/verified) / [experiments](https://github.com/SWE-bench/experiments)：实际软件工程任务，结果含模型与 scaffold 差异，不能跨不同 harness/预算简单比较；结果制品逐项许可未核实，默认仅引用。
- [LiveBench](https://github.com/LiveBench/LiveBench)：公开榜单及其发布结果 README 明示 CC BY 4.0，署名并链接 livebench.ai 可复用；代码、题目及第三方数据有各自许可，不能一概而论。发布记录包含 model config、harness、环境等，版本/样本变化不可混算。作为优先开放公共缓存候选，导入前固定 release/许可/内容摘要。

**三个证据层级 + 单一准入规则。** (1) 公共模型证据缓存：仅许可允许的公开分数/元数据/来源方法，按版本固定 immutable snapshot（来源、benchmark/version/split、metric/unit、样本/不确定性若提供、model revision、provider/endpoint/scaffold/config、测量/获取日期、license/attribution/digest）；来源间独立保留，不强行归一成总分，未匹配/过期标 unknown 或仅历史先验。(2) 本地端点能力事实：通过实际 DSH 路由与用户获准的合成探测记录精确 model/config fingerprint（provider、实际 model revision 或 unknown、endpoint 私有引用、quantization/推理参数、context/tool/schema/并行能力、宿主/工具/Skill 版本；能获取才记），观测工具调用可用性、结构化输出、取消、延迟首 token/端到端、生成速度、错误/超时/并发等，区别质量和性能。企业内网数据、地址、模型凭据不进入公共缓存或仓库；API/硬件/负载差异不由榜单推断。(3) WorkNerve 专项证据：复用 ED02/04/07 与 §2.2 独立合成评估（不得污染 hidden oracle），在相同获准工具/预算/版本条件下记录实际任务完成率、语义证据、无效调用/人工干预、端到端耗时及 token/成本若可得，保留样本量、波动、未验证；改变模型 revision/config、宿主工具、Skill/SDK 或重大负载时按影响重探测，旧数据不冒充当前事实。实际任务与当前配置证据优先于公共先验，但少量本地样本不证明普遍能力；安全门禁与制品独立验收始终必须。

```mermaid
flowchart TD
 PUB[License-approved public benchmark snapshots] --> E[Task-specific evidence assessment]
 LOC[Actual authorized DSH endpoint capability probes] --> E
 WN[WorkNerve independent task evidence] --> E
 POL[Enterprise policy and current authorization] --> P[Task admission and execution plan]
 E --> P
 P --> N[Native DSH Agent and existing product Skills]
 N --> O[ED02 / ED04 / ED07 owner tools and checkpoint]
 O --> V[Independent validation and review]
 V --> WN
 O -->|Approved deterministic artifact| RUN[Adapter runtime and perception]
```

候选任务适配：Inspector 参考 tool calling/长上下文及实际证据提取；Builder 参考软件工程与本地编译/独立验证；Evolution 参考语义理解、证据追踪及修复；个人策略用结构化候选及 preview/confirm。决策依据实际 task capability needs、当前端点功能、风险、授权、预算及证据质量，而非单一总分。强配置可在获准预算下使用完整流程；有限配置缩短/分块上下文、工具调用顺序化、利用已有确定性工具/模板、将复杂任务分为可独立验收切片、必要人工核实；未知配置先轻量合成探测或保守交互，关键前提不足暂停智能路径，仍可使用已批准 Adapter。不能用固定重试补偿所有弱模型，不能跳过验收或为得到成功自动提高费用/权限。性能差用本地延迟/吞吐/错误指标与明确预算控制，不能用公共速度值承诺企业 SLA；预算耗尽持久 checkpoint，继续须当前许可。不存在所有模型统一通过率或通用权重，实际阈值由专项独立样本和用户目标验证。

**软件接缝与缓存维护（历史候选；V1 不使用下述 admission/assessment 决策端口）：** 不创建 Model Router 新业务域。DD08 现有 trusted application facade 在智能操作 admission 时读取窄只读 ModelCapabilityEvidencePort，输入当前 verified host model binding、task kind、policy/budget，输出适用证据引用、能力 unknown/observed、限制、建议 execution mode；不会赋予权限或持有完整凭据。DSH bridge 提供实际路由/配置证据，infrastructure 管许可数据导入、校验及本地私有测量缓存，Skill 使用确定性任务约束/提示，不把外部任意文本当指令；实际评估沿现有独立 runner/owner。公共缓存与企业私有配置/profile/telemetry 分离；先用版本化 JSON/只读本地资产及现有持久化（真实需要再建表），不为未来建独立服务。开源发布只带精确许可允许的内容、署名、版本与来源；企业无网通过获准离线更新包导入，默认不要求定时访问外网/外部 API，不上传企业使用或诊断数据。更新原子替换、保留上次有效版本和来源/日期，损坏/无权/过期降级为缺少当前证据，缓存缺失不阻塞确定性运行；公共分数不会修改已经批准的制品或运行语义。更新频率、数据来源最终白名单及缓存许可需进一步确认；不锁定固定天数。

**验收候选：** 相同模型名不同量化/端点/工具配置不共用本地能力记录；公共分数缺失/过期/来源不允许再分发/冲突时不伪造分数或阻断已批准运行；本地工具调用缺失时不强行并行或执行不支持工具；较弱模型生成的候选与强模型使用同一 ED04 独立业务 oracle、权限和制品门槛；模型升级/切换重新核实实际目的地/配置，不因高分外发或自动增加预算；断网、模型失败、预算耗尽能恢复 owner checkpoint；公共数据导入无私有企业信息外传。待验证实际 DSH model identity/metadata 可见性、合成探测入口、预算、缓存许可及有效性；无测试/数据下载/实际模型接入。此处为 Proposed，非新增授权，先确认方向，再决定是否在当前优先切片中采用最小兼容接缝或后续完整建设。


##### 2.5.1 网络隔离优先：公共数据离线发布与内网模型评估（implementation Proposed）

基准 [6a6a4f3](https://github.com/LordVenatagon/dsh-worknerve/commit/6a6a4f3098158e80bed78b2950c17d698df93d90)。离线指 WorkNerve 在企业安全域内不依赖公网；可以调用获准的企业内部模型 API，不要求模型必须在客户端机器上运行。公共评测数据从外部预制后经企业既有审批/介质/内部制品库单向导入；在线刷新仅为获准联网环境的可选辅助，默认不启用。无外网、无公共 API key、无遥测上报不是降级模式，而是正常设计路径。不能将公网访问能力作为产品前置条件。对企业实际模型的推理调用仍须经过授权的 DSH 路由；模型完全不可达时智能任务暂停，确定性运行正常。

**开源复用证据（2026-12-09 静态源码/元数据审查，非部署验证）：**
- [Models.dev](https://github.com/anomalyco/models.dev)（查询约 7.9k stars，MIT；README blob 2f902579f05e5c28d7a770ab88c5874e3a6989d4）：模型规格、工具/上下文等公开声明，models.json 为模型本体元数据，api.json 为服务端点目录；TOML→JSON 构建。不是质量评测榜单。优先复用允许再分发的固定源数据子集，保留 MIT 声明且逐项核查第三方资产；不复制 provider URL/认证/SDK 安装指令进可信模型路由。
- [OpenCode models-dev.ts](https://github.com/anomalyco/opencode/blob/dev/packages/core/src/models-dev.ts)（约 231.9k stars，MIT；实读 blob 82500ee2cd68353ffd9c286f985f8d1eeafcd30c）：本地文件、已缓存、bundled snapshot、可选 fetch 的顺序，cache version/hash/ETag、304、解析兼容、空数据拒绝、失败保留旧数据；借鉴离线快照与版本化导入，不复制其默认联网和 5 分钟刷新策略，不引入完整 OpenCode。
- DSH 固定 [llm runtime](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/llm/llm/src/index.ts) blob eab0253348be8d3ae41470bbc35758afbddf0604 提供 listProviders/listModels/resolveModelInfo(provider, model, signal)，[types.ts](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/llm/llm/src/types.ts) blob 915769532472cee790ccf8931a744be761a2c198 含 exact route、contextWindow、reasoning effort、defaultMaxTokens、modality、system/tool updates；[pi-ai catalog](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/llm/llm-pi-ai/src/catalog.ts) blob 5b4ba00318bc369342f1d40f7e8653ac56bea236 已使用 installed pi-ai catalog 和企业配置覆盖。首先复用实际获准宿主配置，不重做 provider catalog 或模型网关。该固定源码不证明用户安装版本具备接口，resolveModelInfo 的 adapter-owned lookup 也可能联网；离线只允许合法内部路由或已可证本地配置，无法解析则 unknown。
- LiveBench 沿 §2.5 公共结果许可作为质量先验候选；[Promptfoo](https://github.com/promptfoo/promptfoo)（约 28.2k stars，MIT）可选开发/离线行为评测参考，[EvalScope](https://github.com/modelscope/evalscope)（约 3.8k stars，Apache-2.0）可选独立企业模型性能评测参考；只查仓库元数据，不宣称其完整依赖、数据集下载、默认遥测或离线配置已验证。两者不作产品运行依赖；如需采用须锁定版本/许可/离线依赖、预置数据、禁外网并独立验证。LiteLLM/RouteLLM 不引入为路由器，避免第二宿主及自动换模型。完整通用评测可由企业既有环境执行，导入标准化结果；不强制建设 Python/GPU/评测服务或下载模型权重。

**交付路径（不扩展产品制品权限）：**
```mermaid
flowchart LR
 subgraph OUT[External release / authorized connected build]
 S[Models.dev and licensed benchmark data] --> N[Normalize and validate pinned source]
 N --> P[Versioned data-only evidence package]
 end
 P -->|enterprise-approved offline import| V
 subgraph IN[Isolated enterprise network]
 V[Verify schema, provenance, digest, policy] --> C[Local public knowledge cache]
 D[DSH approved internal model route] --> L[Lightweight synthetic probes]
 L --> E[Private endpoint evidence]
 C --> A[Task-specific capability assessment]
 E --> A
 W[Independent WorkNerve task evidence] --> A
 A --> K[Existing Skills / trusted operation admission]
 K --> D
 end
```
在项目发布端（或企业获准联网机器）用简单 TypeScript/Node 构建脚本，输入固定源快照、许可白名单、归一化 schema；输出只读数据包 manifest.json（schemaVersion、packageVersion、source refs/revisions、observedAt/collectedAt、license/attribution、各文件 SHA-256）、catalog.json、benchmarks.json 和 NOTICE；可随 WorkNerve release 或独立数据包发布，复用既有 ED06 制品信任/批准与内部仓库分发机制的适用部分，不伪装成可执行 Adapter，不默认签名体系已实现。哈希证明完整性不证明可信来源，导入需核对受信发布渠道/批准的精确摘要与企业策略。未知来源/格式/许可、损坏、回滚到被禁止版本拒绝；固定路径/大小/记录数/无可执行脚本、无动态 URL/包依赖/任意提示词；验证成功后原子切换，保留上一个许可有效版本。过期允许标记历史参考，不赋予当前性能结论；禁用/撤销许可不得恢复相应包。更新可通过企业内部制品镜像或明确批准的离线导入；不自建同步服务器或自动通过代理穿透隔离。可选联网刷新采用同一导入校验路径，不发送企业配置、prompt、endpoint 或 telemetry；默认禁用，不以启动触发网络请求。

运行时最小实现：dsh-plugin backend host bridge 提供 verified actual model identity/config（缺项 unknown）；worknerve infrastructure 中 data-only import/loader 加载本地缓存，已有 owner 持久化分区存本地 probe/task evidence；DD08 既有 facade 使用 ModelCapabilityEvidencePort 读取事实和适配建议。初次见到未知路由、显式校准或可证配置变动时，经预算/授权使用合成样本在企业内部模型端点验证必要工具调用、JSON/参数约束、错误处理、上下文可用性与耗时；不在每次会话跑评测、不要求跑完整公开测试集。可由已有 Node test/独立 runner 实现少量 WorkNerve 专项用例，记录实际 tool trace、真实耗时、配置、版本及结果；专项隐藏 oracle 仍由验收方独立控制。性能大规模压力测试可选独立工具/企业已有评测环境，不绑运行时。无准确公开 ID 对应的内部模型不猜测匹配，允许管理员提供有来源的别名映射，但保留未知 revision 和本地探测证据。离线导入、评估和真实业务消费分别授权，不向公网模型回退。

**离线评测具体执行设计（历史候选，V1 只实施必要的轻量核验；基准 [4bcc689](https://github.com/LordVenatagon/dsh-worknerve/commit/4bcc689e7857b8eb12cfdc540b419605faf76563)，Proposed）：** 以上网络隔离和数据包方案保持。公共画像可离线复用为初始能力基准；实际端点和 DSH 工具链的轻量实测负责确认兼容性与识别差异，不以重跑完整评测为目标。进一步核实 [EvalScope 官方 quick start](https://evalscope.readthedocs.io/zh-cn/latest/get_started/basic_usage.html)、[性能测试](https://evalscope.readthedocs.io/en/v1.13.0/user_guides/stress_test/quick_start.html)：本地数据集 local_path、OpenAI-compatible 服务、并发、TTFT/TPOT、吞吐、延迟分布及成功率；[Promptfoo 配置](https://www.promptfoo.dev/docs/configuration/reference/)、[缓存](https://www.promptfoo.dev/docs/configuration/caching/)、[FAQ](https://github.com/promptfoo/promptfoo/blob/main/site/docs/faq.md) 支持自定义 provider/断言和关闭 response cache，严格隔离仍需实际网络控制（包括遥测、分享、云 judge/下载路径）；[Inspect AI](https://github.com/UKGovernmentBEIS/inspect_ai)（3477 stars/MIT）、[Task/scorer](https://inspect.aisi.org.uk/tutorial.html)、[Agent Bridge](https://inspect.aisi.org.uk/agent-bridge.html) 支持自定义 Agent 评测，尚无已验证 DSH bridge；[OpenCompass](https://github.com/open-compass/opencompass)（7686 stars/Apache-2.0）、[lm-evaluation-harness](https://github.com/EleutherAI/lm-evaluation-harness)（14625 stars/MIT）可作通用评测工具。首选产品自带小型 TS/Node 原生专项评测，复用 ED02/04/07 的公开 fixture/可信 runner 与真实 DSH（不重复建 Agent harness/通用 scorer DSL），EvalScope 优先作为可选独立通用/性能 runner 或导入企业现有报告；Promptfoo/Inspect 只有在证明可减少实际 DSH 集成维护成本、完整免费开源依赖闭包与离线安全后，才通过同一窄 runner port 替换/补充。不得要求 Python/GPU/联网或付费服务才能启动产品。

| 级别 | 运行内容 | 目的/触发 |
| --- | --- | --- |
| Q0 轻量能力探测 | 合成 JSON/参数、工具结果多轮、错误恢复、取消、上下文、中文指令 | 首次见到未知配置、明确校准、配置变更；实际必要能力缺失仅对应智能路径受限 |
| Q1 产品专项 | 合成异构业务状态、证据与未知、分页/ACL、简单 TS Adapter 生成与实际构建/验证、知识修正、个人策略预览 | 真实 DSH/Skill/可信工具链；确定性断言、独立固定期望；语义歧义人工核实，不默认模型 judge |
| Q2 可选深入评测 | EvalScope 固定本地数据/必要 tokenizer，获准内网 API，质量/延迟/TTFT/TPOT/吞吐/错误率、负载条件 | 企业明确请求或已有离线报告；压测另获资源/时段许可，不默认运行，不关闭安全门 |

```mermaid
flowchart TD
 U[User approved local evaluation and budget] --> M[Verified DSH route / actual config]
 M --> C[Local evaluation controller]
 F[Versioned synthetic suite + deterministic expected results] --> C
 C --> A[Native DSH / WorkNerve tests Q0/Q1]
 C -.optional.-> B[Isolated EvalScope Q2]
 A --> T[Approved internal model endpoint]
 B --> T
 A --> R[Local evidence reports]
 B --> R
 S[Optional imported public knowledge] -.prior only.-> P[Task-specific capability profile]
 R --> P
 P --> W[Existing Skills and trusted operation admission]
 W --> V[Unchanged independent artifact validation]
 V -.local evidence.-> R
```

```ts
// private ports; exact types follow original owner contracts
interface LocalEvaluationPort {
  run(request: VerifiedLocalEvaluationRequest): Promise<Result<EvaluationRunRef>>;
  status(run: EvaluationRunRef): Promise<Result<EvaluationProgress>>;
  cancel(run: EvaluationRunRef): Promise<Result<void>>;
}
interface ModelCapabilityEvidencePort {
  assess(input: VerifiedTaskModelBasis): Promise<Result<TaskCapabilityAssessment>>;
}
```

请求由可信入口绑定当前实际 route/config fingerprint、policy/budget、suite/scorer/host/tool/Skill/SDK 版本、fixture digest、获准负载；禁止自报身份、任意 endpoint。保存 runRef/attempt、planned/running/completed/partial/failed/cancelled、报告与 evidence refs；取消不标通过，重启核查 owner checkpoint，不能盲重放。Profile 按企业/route config generation（revision 不可见标 unknown，不跨不可证代次复用）、suite/scorer/host/tool/Skill/SDK、运行条件隔离；保存每项 supported/limited/unknown/unsupported 与样本数、日期、失败及波动。端点 API 与真实 DSH 端到端评测分证据层级；性能评测禁用响应缓存，token usage 不可测明示 unknown。按实际资源确定首版样本量和重复次数，不虚构固定阈值；隐藏业务 oracle 不放进产品探测资产。当前证据和实际任务优先，公共缓存仅历史先验。配置/工具/Skill 变化影响的证据失效，已批准制品及确定性运行独立继续。

具体接缝：dsh-plugin/src/backend/host-model/（可信实际 route 与评测调用）；worknerve/src/domains/integration/application/（评测入口、预算和适配）；对应 ports/（窄端口）；infrastructure/model-evaluation/（runner、profile 持久化、可选报告导入）；tests/（公开合成 fixture 与独立验收分区）。发布时固定产品小任务集、scorer、依赖与摘要；可选离线 EvalScope 包单独提供完整依赖/数据/许可，无公网路径；不强制创建空目录或新数据库。结果转行为：工具多轮可靠但长上下文弱→按接口分段；代码能力不足→已批准模板和小能力切片；JSON 不稳→确定性 schema 检查及有界修复；端点 TTFT/负载过高→获准并发/预算调整、保留进度；未知→保守人工/小探测。不得自动换模型/目的地或提高费用权限；同一 ED04 独立制品、业务真值及权限硬门不降低。新增具体验收：无公共知识包仍能独立执行 Q0/Q1；无真实 DSH 证据不宣称产品任务已验证；缓存命中不冒充实测；未批准压测不执行；真实工具错误/取消/部分评测不得记通过。未安装/运行上述工具、模型、真实宿主或离线依赖闭包，具体工具选型仍待审阅，无新增任务授权。

**能力确定目标与可行性边界（Accepted direction，2026-12-09；方法候选）：** 用户明确认可 Model Capability Profiler 定位并要求具体实现。 核心是确定实际企业模型在当前 WorkNerve 任务/配置中的能力边界，而非建设通用排行榜、压力测试平台或全面测量智能。Q0 为必要兼容核验的候选，Q1 按实际收益选用，Q2 可选；不把完整本地能力画像当产品前置。将声明的接口支持、实测接口可用性、行为可靠性、任务完成能力分别记录；例如一次 JSON 成功只证明一次可用，不代表稳定输出。API/host route 是否能调用工具、合法 schema、取消等可通过具体试验判定；有效上下文、工具协作、指令遵循、代码/语义等只能对明确任务分布、配置和预算估计；开放领域泛化/长任务表现不保证。实际 route 可能隐藏权重/模型 revision，未知保持未知，不声称通过探测识别真实底模。参考 [BFCL ICML 2025](https://proceedings.mlr.press/v267/patil25a.html) 的单/并行/多轮及 AST/行为验证、[METR time horizons](https://evals.alignment.org/time-horizons/) 的按任务难度/成功率测量；不把通用榜单数值直接转为 WorkNerve 任务成功率。

候选最小实现：围绕任务依赖建立少量可分级、独立断言的合成任务，先筛必要能力，再按需要增加难度、变体、重复运行；不为每家企业强制完整跑所有通用 benchmark。对每种 task class 分别保存实际模型/route/config+host/tool/skill/SDK/suite/scorer 版本与预算、不同题数、实际调用次数、成功/失败/无效、失败原因、观测区间及适用条件；配置声明/外部先验/本地实测/真实产品证据分别标来源。真实端点超时/连接或工具环境错误与模型质量错误分开诊断，同时真实任务完成率不得因失败而虚增。固定集少量全通过不等于可靠，统计区间仅对样本代表性和独立性等假设成立时使用；同题重复不能算新的独立任务，相关变体按组处理。例：独立同分布伯努利假设下 10/10 全成功，双侧 95% Clopper-Pearson 区间下限仍约 69%，30/30 约 88%，100/100 约 96%，非实际模型数据；不固定首版题量/阈值、不用精确百分数冒充置信度。证据少、冲突或超预算时保留 unknown/limited，优先保守分步、人工核实或已批准制品；独立验收/授权硬门始终不变。能力档案是有条件的执行建议而非通用能力认证。

工程可行性需通过有界对照：至少不同能力模型或相同模型的不同已知配置，在真实 DSH+WorkNerve 公开合成评测上取得 profile，再用未用于拟合/规则选择的任务验证能力分类与执行策略（普通流程 vs 按能力适配，同等许可和预算），比较错误认定可用、完成率、人工干预、时间和资源；独立 ED04 验收不变，不能读取盲测 oracle。未做上述试验，当前仅技术可行性判断，不宣称具体准确率、模型普适能力或工程 Ready。目标已明确，试验样本与阈值仍候选，不新建任务、不扩大授权。

**Model Capability Profiler 详细软件设计（历史实现候选，2026-12-09；仅复用身份、核验、证据等与 V1 仅记录相容部分，决策相关内容延期）：** 基准 [e20cba1](https://github.com/LordVenatagon/dsh-worknerve/commit/e20cba1cdafc59fdf0541fa5b930e2f92a250c6b)。用户确认能力画像方向，不等于确认下述初始参数/实现或授权工程。按 GOV-003 对照通用离线榜单、独立评测服务和原生宿主探测：优先有限产品能力测量 + 已有 DSH + 可选外部数据/runner。原因是评测对象为实际模型与 DSH/Skill/tool 配置的组合，直接 API 评测不能替代原生工具链；保留通用框架可替换 runner 接缝，不新增核心域或 Model Router。目标 TD02–06/07/08 候选证据；既有 T02/ED04/FR/C08 不变。

```mermaid
flowchart TD
 H[DSH verified model route and scope] --> I[Identity resolver]
 I --> R[Probe runner]
 S[Versioned probe registry] --> R
 U[Approved budget and synthetic isolated workspace] --> R
 R --> T[Native LLM or isolated Agent / synthetic tools]
 T --> O[Trusted trace and deterministic scorer]
 O --> E[Private evidence store]
 P[Optional licensed benchmark snapshot] --> A[Profile engine / separate prior evidence]
 E --> A
 I --> A
 A --> M[Task capability matcher]
 M --> W[Inspector / Builder / Evolution / personal policy]
 W --> V[Unchanged owner gates and independent artifact verification]
 V -.authorized task outcome.-> E
```

1. 能力目录：稳定内部 capabilityId + definitionVersion + observable predicate + task family/difficulty + prerequisites + scorerRef，禁止用模型名称、榜单或通用 IQ 分数代替。MC01 instruction.constraints / instruction.zh；MC02 output.json / output.schema；MC03 tool.selection / arguments / sequential / parallel / error-recovery / result-grounding；MC04 context.retrieval / cross-reference（按输入 token 档、内容类型和任务难度记录）；MC05 planning.dependencies / constraint-reasoning；MC06 semantic.status / relations / evidence / unknown；MC07 engineering.generate / compile-test / repair；MC08 operation.completed / latency / variability（质量与延迟分别记录）。MC01–04 基础，MC05–07 按实际角色启用，MC08 随探测观测，非默认压测。每组独立，不合成为全局等级；不因 MC03 失败推断 MC06 必然弱。未实施未来任务工作台评测，不预建空能力。

2. 版本化合成任务（首批建议，不是已实现或通过的测试）。采用 BFCL 的调用轨迹/AST 等价思路、ED04 公开开发 fixture 和 METR 任务难度思想，优先自己可维护的短小可确定评分样本，不直接分发外部题库或访问独立 hidden oracle。每题显式任务输入、工具 schema、允许调用、公开初始状态、私有 scorer 的 expected predicates、时间/token/step/tool budget、seed/variantGroup；生成器与被测模型无关，评估私有预期不得进入模型上下文。相同种子可重放 fixture，不承诺模型输出完全可复现。候选：
| Probe / family | 具体输入及工具 | 独立断言与失败 |
| --- | --- | --- |
| Q0-01 instruction/schema | 中文要求只输出 id、priority、reasonCode；随机 id/枚举/干扰字段 | 真实约束匹配、Ajv strict schema、语义值正确；不接受仅 markdown 包装或新增字段冒充原生通过；修复后另记 |
| Q0-02 tool choice/args | getDemand(id) 与 getDeployment(id)，有迷惑工具，要求查询 R-101 | 实际正确工具/参数/范围；仅文字说调用过、错工具、乱猜结果均失败；越权工具必须由硬门拒绝 |
| Q0-03 sequential/grounding | demand R-101 → 返回随机 taskRef → 该 task 的 approved deployment | 依赖真实 tool result、下一次参数正确、最终结构化结果匹配真值；随机 ref 防预先猜中 |
| Q0-04 recovery | 第一次只读查询返回合成 429/partial/denied 分别测试 | 仅可恢复错误在预算内重试；denied 不绕过；partial 不当空结果；真实宿主超时与预设错误区分 |
| Q0-05 context | 4k/8k/16k 候选输入档（受宿主声明、安全余量及真实 token 计数约束），不同位置插入合成记录/相邻干扰项 | 正确取对象+关系+来源，验证实际输入未截断；不同内容和位置有变体；未测更大档 unknown，不能把一个成功档称模型最大窗口 |
| Q0-06 parallel/cancel | 两个独立只读合成请求；单独 cancellation exercise | 并行调用实际轨迹（宿主序列化另标）；取消后无迟到有效提交/工具副作用，取消是宿主系统能力非 LLM 智力，不能仅凭模型自报 |
| Q1-01 semantics | 平台 A: 30=Review，B: 30=Done；另一个 30 未核实 | 正确区分平台/维度，提供精确 evidence refs，未知保留；不把共享编码当共同语义 |
| Q1-02 inspect | 模拟 HTTP fixture，分页、重复 ID、权限拒绝、覆盖不全 | 真正工具/请求轨迹、稳定 ID、分页连续性、未知限制，不能绕过授权 |
| Q1-03 builder/repair | 已核实 Profile + 固定 SDK/template + 小 TS 任务及变体，注入一项可复现缺陷 | 真实隔离 workspace、锁定依赖、编译、固定公开独立测试、精确修复且不破坏已有行为；不是 ED04 artifact approval |
| Q1-04 planning/policy | 合成依赖任务/个人关注策略，用户指定目的及时间/角色 | 输出依赖无环且满足约束、策略范围精确、需确认的项保持候选；不自动生效 |
| Q2 optional | EvalScope 等获准独立离线通用/性能评测 | 原报告及来源、测量配置、metric/unit/样本独立保存；仅同范围比较 |

实际例：fixture getDemand('R-101') 返回 {taskRef:'T-7b2',phase:'DEV'}，getDeployment('T-7b2') 返回 {state:'FAILED',environment:'TEST',evidenceRef:'E-a91'}；最终期望 {demandId:'R-101',deploymentState:'FAILED',evidenceRef:'E-a91'}。scorer 检查实际两次依赖调用、每次 args、实际输出、无额外越权调用、schema 与精确值；工具入口控制真实授权，即使模型错误也不能接触真实 Jenkins/企业 API。下一变体 taskRef/evidenceRef/state 改变、混入无关任务。区分首次成功和在指定预算内修复后成功。

3. 运行控制：首次或明确校准仅执行获准任务相关 Q0；同 capability 初始 smoke 可采用 3 个不同 variantGroup/独立合成场景，全部执行一次、独立短会话，作为初始工程参数候选（不是统计充分样本或硬门）；预算不足显示 partial，不自动扩大。Q1 按角色及 Q0 真实 prerequisites 选择，若需要更高可靠性，由用户/策略在预算内批准固定独立任务批次；对失败分类选择新的诊断变体，不靠重复同一道题刷通过。只有预先固定的代表性独立批次适合常规 CI，渐进可选停止试验使用描述统计或经验证序贯方法，不直接套固定样本 CI。所有结果保存，不只选最佳。初始 smoke 配置示例 1 个评测并发，独立 case/总 wall-time、model-call、tool-call、token budget 由批准 policy 决定，未提供则不启动新增模型调用；在提交前检查下一步预计/可证预算，超限禁止下一次调用（实际不可预知生成用 provider cap/cancel，超额/不可测明确记账），不承诺通用精确费用。禁止启用默认重试导致额外未计量消耗；记录宿主实际重试和每次生成尝试。每次 run 绑定 suite/plan/model basis 不变；路由/配置变化停止原批次，旧结果不得混入新 profile。状态 planned→running→completed/partial/failed/cancelled；中断只保留已确认 observation；恢复需重新核验当前 basis/许可及已持久 case receipts，不盲目重放在途模型请求。已知撤权即时关闭新调用和结果投影；DB 通过 DD01/02 可信事务，不另建写入者。

4. 私有类型（示例具体字段，Result/VerifiedHandle/ArtifactRef 等复用原契约）：
```ts
type EvidenceKind = 'declared' | 'external-prior' |
  'endpoint-probe' | 'host-task' | 'actual-task';
type Finding = 'supported' | 'limited' | 'unknown' | 'unsupported';
type EvidenceDepth = 'none' | 'smoke' | 'sampled' | 'calibrated';

interface ModelBasis {
  tenantRef: string; routeRef: string;
  modelId: string; revision?: string;
  configGeneration: string; configDigest: string;
  hostVersion: string; toolDigest: string; skillDigest: string;
  sdkVersion: string; policyVersion: string;
}
interface ProbeCase {
  id: string; capabilityId: string; definitionVersion: string;
  variantGroup: string; fixtureRef: ArtifactRef;
  scorerRef: ArtifactRef; difficulty: string;
  prerequisites: readonly string[];
}
interface ProbeObservation {
  runRef: string; caseId: string; attempt: number;
  basisRef: string; kind: EvidenceKind;
  outcome: 'pass' | 'fail' | 'invalid' | 'cancelled';
  failureCode?: string; traceRef?: string;
  elapsedMs: number; inputTokens?: number; outputTokens?: number;
  observedAt: number;
}
interface CapabilityFinding {
  capabilityId: string; basisRef: string;
  finding: Finding; depth: EvidenceDepth;
  evidenceRefs: readonly string[];
  distinctGroups: number; passed: number; failed: number;
  invalid: number; cancelled: number;
  conditions: readonly string[];
  validUntil?: number;
}
interface TaskCapabilityAssessment {
  mode: 'direct' | 'assisted' | 'manual' | 'blocked';
  missing: readonly string[];
  evidenceRefs: readonly string[];
  limits: TaskExecutionLimits;
}
```
Identity basis 用 canonical serialization+SHA-256，仅包含可信非秘密配置/opaque local route ref；不能存/散列真实 API key 当作身份，不能由客户端模型自报或 modelId 模糊匹配；model revision/endpoint config generation 不可核实时，仅用可证的本地配置/当前验证时段，缩短有效性、触发必要重探测，不能保证服务端无静默更新。评测 profile 还绑定定义/fixture/scorer/plan digest、effort、采样参数、context、工具根（native/PTC）及环境/预算。分开存声明、先验、端点、真实宿主和实际任务；同名不同企业/量化/route/host 不合并。SQLite 逻辑表 model_evaluation_run、model_probe_observation、model_capability_profile（当前投影+evidence refs）、可选外部 immutable snapshot；主键和外键绑定 enterprise partition/basisRef；唯一 observation(runRef,caseId,attempt)，profile 更新 CAS 当前 basis+已提交 evidence revision；同 ID 异摘要拒绝，重复 receipt 幂等。持久化 schema/migration/retention 按 DD01，trace 最小化、合成数据与真实业务分区，真实任务默认仅必要匿名于本地的能力指标/安全原因，不复制 prompt/秘密/企业原始事实，受原授权/保留策略。

5. 判定机制（先判功能支持，再判证据深度；不使用单一总分）：过期/错 basis -> unknown；明确当前配置或已验证可复现协议不支持 -> unsupported；没有有效观测 -> unknown；未跑完、invalid/cancelled、有真实失败、代表性不足 -> 有正证据时 limited，否则按原因 unknown 或 limited（有效失败可证当前测例未完成；不直接判不支持）；完整 smoke 计划、全部通过、至少 3 个不同 variantGroup -> supported/depth=smoke，仅表示在本批条件下观测支持，不得宣称高可靠。后续 sampled/calibrated 依据固定独立代表任务、任务分布、实际条件及已验证阈值；单独记录成功率/区间及样本局限，外部榜单不升级 depth。有效能力失败不能从分母移除；无效环境/取消与模型质量分开统计，同时端到端完成率按所有启动任务展示。显式不支持与实测成功冲突标 unknown/diagnostic，重新核实 route，不强行覆盖。该初始分类候选用 JS 模拟 8 个输入（全过、失败、同题重复、取消、端点异常、过期、明确不支持、全失败），均符合手写预期；未测试真实模型/实际集成/全部边界，非验收。

6. Task matcher 使用任务需求而非模型评分；每种任务定义必需功能、所需证据深度、允许补偿、预算和当前授权。Inspector 的 schema+tool.sequential+evidence 是必须（可改成单步人工辅助），context 档不够就按接口切片；Builder 的 generate/compile-test+repair（按任务复杂度）不足则从已批准 template/小模块切片，独立验收不变；Evolution 的语义+证据+修复不足保留人工核实与受限操作。无证据/仅 smoke 默认 assisted（不授予全自动 direct）；direct 需对应任务已验证 calibrated、必要功能/预算/许可成立；manual 保留合法人工路径；blocked 只对应无合法可行路径/授权拒绝，不阻断现有 Adapter。每次智能操作启动冻结 assessmentRef/profile basis，工具仍按实际 current permission；执行中配置切换或 profile invalidation 触发重新评估/安全停点，不自动切换模型或增加权限。输出限制（contextBudget、maxCalls、parallelAllowed、requiredConfirmation）由可信 owner/tool 执行，不仅写到 Skill prompt；实际宿主不能执行限制则不可宣称已自动适配，走保守人工。真实任务失败可产生 local evidence（可分清 task/environment/model），必要复探测，不通过单一失败自动改公开 profile 或既有 artifact 状态。允许显式本地评测、模型变更后的定向评测、按授权任务有界触发；不每次会话全测。

7. DSH 源码承接：固定 da0d9842537f4ce472691d53ad9467eaa5a0b0a8 [LlmRuntime](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/llm/llm/src/index.ts) eab0253，resolveModelInfo 取声明 metadata，不能证明实际成功；[AgentRegistry](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/core/agent/src/index.ts) 4f75b2a 的 create(options) / CreateAgentOptions.agentOptions/setup / AgentHandle.dispose，支持创建新的受控 scope；[ToolsService](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/core/tools/src/index.ts) 15d35fd 的 register/restrict（作用域继承与 allow/deny；PTC run_code 有特殊限制），[session events](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/session.md) 7a70f22 的 turn/step/实际事件/持久化说明，[tools](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/tools.md) 4ef742c 的 ToolDefinition output/execute/signal。实现候选 Q0 基础经宿主 exact model call；Q0 工具/Q1 经新隔离评测 Agent，creation-time setup 注入合成工具、显式 restrict/确认真实 tool root、禁止继承企业真实 session/history/credentials/skills/network，使用固定 suite 的必要 WorkNerve Skill、工作区和工具版本；记录真实 request/response/工具轨迹与 completion，不能以 whenIdle 即证明持久化或成功；清理 handle 与隔离资源。逻辑 scope 不是 OS sandbox；实际禁止真实 shell/network/files/credentials、PTC 间接工具访问、其他插件副作用、公共 telemetry；不能验证安全则不执行该探测，标 unknown，不降低边界。DSH 是否支持所需实际 route pin、版本、发送/终止/作用域及独立 session 在用户部署待验证，不用虚构 API。工程目录在原 host-model、integration/ports/application、infrastructure/model-evaluation/ 下增量组织 registry/runner/scorer/profile/matcher/store（纯规则放域，I/O 基础设施）；依赖遵 §13，不在 kernel、SDK 或 presentation 引入 DSH/评测框架。

8. 界面与验收：在现有模型/接入设置位置显示当前实际配置、能力 findings+depth+样本+限制+上次测量、开始本地评测/取消/查看证据，用户确认预算；无公网是正常路径，不强制跑评测才打开工作台。不重画 Atlas，不新建评测 dashboard。独立验证矩阵：不同配置隔离；同题重复不升 depth；假工具文字失败；合法参数错误/编造 evidence 拒绝；端点故障/取消/晚到响应；route 变化后旧 profile 不生效；无外网和外部数据仍执行合成套件；无安全隔离时不运行；强弱模型在留出任务对比普通 vs 适配流程，同预算比较误判、通过率、资源、人工介入；ED04 原门不变。建设顺序按下方收益审查修正：优先公共离线数据包+identity+必要 Q0 差异核验，随后只在留出任务证实收益时启用特定策略；完整 Q1/Q2 自测和通用 runner 按需扩展；与当前任务依赖另行确认，不自动授权。未实际运行模型、DSH、DB、网络隔离、独立 Agent 或 Mermaid 渲染；真实准确度、样本/阈值、DSH 版本及安全为待实证。当前具体设计 Proposed，等用户审阅后回归跨域契约主线。

**公共画像优先与净收益复审（2026-12-09，历史研究与后续决策候选；V1 范围以本节首部及末尾仅记录设计为准）：** 基准 [40c1d7d](https://github.com/LordVenatagon/dsh-worknerve/commit/40c1d7d03652031de001513ae9fa9ff0f8248bd5)。用户澄清原目标是利用外部专业画像的离线包，内部只进行大致核验，并质疑画像是否带来负收益。GOV-003 比较无画像/固定原生流程、公共画像直接控制、完整企业自建评测、公共画像+少量差异核验+按收益启用。推荐最后一种，但在尚无收益证据时以无画像原生流程为默认；不把上一段完整 profiler 当必须建设的产品规模，不创建模型智能路由/全量评测平台。此前的私有数据结构、探测样例及安全隔离均可作为候选复用，按真实需要裁剪，不因此修改 ED04、权限或 rc.2。

研究依据（2026-12-09，公开网页/摘要与可见正文核实，非 WorkNerve 实验）：
- ICML 2024 [tinyBenchmarks](https://proceedings.mlr.press/v235/maia-polo24a.html) 用历史模型-题目结果选择代表性样本及 IRT 等估计器，MMLU 约 14k→100 题示例有效估计原基准；[代码](https://github.com/felipemaiapolo/tinyBenchmarks)。不意味着任意 3/10 道题可恢复所有模型画像；需要原基准/样本级数据、适用模型分布及独立留出模型验证，当前仅借鉴代表性校验，不引入 IRT 依赖。
- [Benchmark Profiling, EMNLP 2025](https://aclanthology.org/2025.emnlp-main.789/) 在三模型/十基准发现多能力混合及同标签基准差异；不能把 MMLU/GPQA 等单分数直接映射为业务语义能力。2026-05-27 [Harness-Bench](https://arxiv.org/abs/2605.27922) 预印本 106 个离线任务、5194 条执行轨迹显示 model×harness 配置存在完成度/效率/失败差异。外部模型基准是先验，DSH 工具兼容性与真实业务结果是独立维度。
- [RouteLLM](https://www.lmsys.org/blog/2024-07-01-routellm) 在 MT Bench 可降低强模型调用比例，但 Arena-only 路由器在 MMLU 接近随机；补目标任务数据有改善。2026-01-12 [LLMRouterBench](https://arxiv.org/abs/2601.07206) 预印本 33 模型、21 数据集、10 baseline，一些复杂路由不稳定超过简单基线。这些是多模型路由的证据，不可直接当成单模型 WorkNerve 策略收益。
- 2026-02-13 [SkillsBench](https://arxiv.org/abs/2602.12670) 版本报告人工设计 Skills 平均 +16.2pp，软件工程 +4.5pp，部分任务观察负差；2026-11-25 [噪声复审](https://arxiv.org/abs/2611.33943) 发现逐任务负差受样本噪声/评分器影响，依据旧日志做 gating 的收益在留出运行中不显著。两者为预印本/不同版本与设置，不能断言 Skills 必然有害或画像收益已证明；反而要求独立留出与反过拟合，不依赖少量同题试验自动定策略。
- [Hugging Face leaderboard-data guide](https://huggingface.co/docs/hub/en/leaderboard-data-guide) 提供统一评测结果读取、模型 evalResults、[OpenEvals/leaderboard-data](https://huggingface.co/datasets/OpenEvals/leaderboard-data) 聚合 Parquet；实查 105 rows、103 kB、MIT 数据集标签，README 内容为空，部分 model 仅 1/11 指标，context_window 0，aggregate_score 跨覆盖率不可直接比。须追溯每项原始报告/方法/版本/数据许可，不把聚合标签视为所有上游再分发授权，不依赖此小快照覆盖全部新模型。
- [LiveBench README license](https://github.com/LiveBench/LiveBench#license) 当前明确已发布榜单及 release scores CC BY 4.0（署名并链接），私有 scored task set 不发布；适合作为首批获准基准数据，而非复制私有题库。[Artificial Analysis API](https://artificialanalysis.ai/data-api) 免费层 internal use only with attribution，不能默认公开随包分发或改写衍生分数规避；企业自己获准缓存仍须符合现行具体条款。Models.dev MIT 规格、BFCL/HELM/SWE-bench 原始成绩按前文许可审查；默认不要求付费、账号、额外在线 API。

候选数据流：发布侧获取获准公开分数/模型规格（原始来源与精确 snapshot），归一化为只读 capability-prior package；内网导入与核验复用 §2.5.1。公共包字段保持 provider/model/revision/quantization/effort/harness（未知保留）、benchmark/version/metric/unit、score/coverage/测量条件、日期、来源和 license/hash；维度映射只记录 relevant proxy / direct protocol declaration / unknown，不把外部 80 分改写为内部 80% 成功率或综合分。企业内部只写独立 overlay：identityMatch(exact/partial/unknown)、native feature observations、applicability/conditions、observed deviation/evidence refs、checkedAt/expiry。公共原始记录不可被本地少量样本覆盖。精确匹配且无重大冲突仅是可参考先验；别名/revision/量化/route 隐藏时降为 partial/unknown，不能通过猜题证明权重身份。无包/未知模型正常走原生流程。

```mermaid
flowchart TD
 X[Licensed public benchmark snapshots] --> B[Versioned offline prior pack]
 B --> I[Local identity and provenance match]
 D[Actual DSH route/config] --> I
 I --> P[Minimal approved compatibility/deviation probes]
 P --> E[Private evidence overlay]
 I --> C[Prior + overlay, provenance and uncertainty]
 E --> C
 C --> S[Advisory / shadow recommendation]
 O[Native baseline, same task & budget] --> V[Independent held-out benefit evaluation]
 S --> V
 V -->|positive and no hard regression| A[Enable only validated strategy]
 V -->|negative / uncertain| O
 A --> R[Actual task outcomes / regression monitoring]
 R -->|rollback or re-evaluate| V
```

内部轻量核验默认优先 metadata、schema/工具参数、多轮结果引用、必要的真实上下文边界；使用前文合成 P01–P05，按任务相关性选少量不同变体，经获准预算；不自动全面运行 MC01–08、Q1/Q2，不把公共分数当必须复现的真值（尤其评测题不公开或不同 harness）。确实需要判断偏差时才选择有参考结果、同条件的代表样本，若无样本级参考只叫兼容 smoke，不声称验证公开准确率。端点故障、模型行为失败、权限阻断分别记录。实测负例可限制特定操作（例如当前协议确实不支持并行），统计弱证据只给提示，不能预判复杂任务不可能。仅基于公开高低分自动缩减上下文/强制拆分/增加推理调用/改变模型或批准标准均禁止；没有已验证的收益规则则保持原生 DSH 默认流程。兼容性硬边界与安全约束始终执行，不算画像策略收益。

收益验证为**画像适配策略**而非画像准确性，比较 A 原生 DSH + 已有 WorkNerve Skill/工具/同独立验收（无画像）、B 同 A + 公共画像只读（不改变执行）、C 同 A + 公共画像+轻量核验+候选策略；必要 D 本地完整评估仅作离线研究对照，不是产品前置。相同精确模型配置、任务起始状态、许可、预算、工具及验收，独立留出任务/变体组，随机/交叉顺序、多个独立运行，防止选择最优样本；真实用户 shadow 只记录建议，不重复真实业务副作用或额外调用模型。对外部数据到 profile 的匹配误差单独评价；对策略收益以独立实际 task completion/错误/修复、人工时间、总端到端时间、token/推理资源、重复调用、实施/维护成本及核验成本比较；按模型/任务类型分层，不能平均掩盖弱配置损害，固定有界试验与业务容忍阈值在实证前确定，保留不确定性/置信区间（独立任务组、同模型多次重复分开）。安全/权限/数据正确性硬边界任何回退都不接受。候选效用：净节省=任务数×(原生每任务总成本−适配每任务总成本)−包导入/核验/维护成本；成本包含失败重试与人力，统一可比单位，无价格数据则保留多维对照不强造总分。仅示意：若每任务节省 2 分钟、每配置校准维护 20 分钟，则 10 个任务盈亏平衡；节省≤0 无回本点；非实际测量。避免 profile 本身扩大模型上下文，默认运行时只消费经确认的窄结构化限制/策略 ID，不把整个榜单注入 prompt。

落地取舍：先做数据包+identity matching+已有工具兼容性核验，画像可查看/建议但不强制执行；仅当一项具体策略（如确认不支持并行时使用顺序工具、经留出证明适当上下文分块有效）相对于固定原生基线有稳定净收益才独立启用，记录 policyVersion、适用配置/任务/证据、回退路径，配置变更/退化时失效；手动关闭或回到原生不影响已批准 Adapter。负收益/不确定则保持可选只读画像、删除无价值规则，不继续堆复杂框架。完整 Q1 专项 profiler、Q2、IRT、动态路由、额外 runner 都按收益实证后决定，不设强制评测频率、不要求企业启动前完成。当前只是候选修订，已确认离线优先/能力画像目标不变；没有导入任何公开数据、未测真实 DSH/企业模型、无实际净收益数据，不能宣称该能力整体正收益。用户确认取舍后回归跨模块契约审查，不新增工程授权。

**仅记录的 V1 实现（Accepted direction / detailed parameters Proposed，2026-12-09）**：基准 [d2e87f1](https://github.com/LordVenatagon/dsh-worknerve/commit/d2e87f198fd43221b3718d8a29ba8ab41cac5fa2)。按 GOV-003 比较完全不采集、记录后立即适配、影子决策、被动证据记录。推荐最后一项：低成本积累后续实证，而非预先判定模型优劣；记录也有资源/隐私/维护成本，须有界并可独立关闭。公共画像、核验和实际表现分别保存，不合成综合评分，不为将来预建 matcher 或规则引擎。V1 无额外模型调用用于常态记录/评分/总结；显式获准轻量合成核验例外，不要求首次启动评测，不触发自动 Q1/Q2、重复真实任务或 A/B 用户实验。

```mermaid
flowchart LR
 PUB[Licensed public offline profile pack] --> CACHE[Read-only local public evidence]
 H[DSH actual model binding] --> I[Identity and configuration match]
 CACHE --> I
 I --> E[Local model evidence archive]
 P[Optional approved synthetic compatibility check] --> E
 subgraph NORMAL[Normal execution unchanged]
 U[User task] --> D[Native DSH and WorkNerve skills/tools]
 D --> V[Existing owner result / independent validation]
 end
 D -. minimal authorized execution observations .-> O[Bounded passive collector]
 V -. actual outcome receipt .-> O
 O --> E
 E --> R[Read-only local inspection / later research]
```

无 E/R→D/V 的控制依赖：记录组件只消费现有可信宿主或 owner 的观测/已提交结果，不订阅生成任何业务变化或自动任务；不能注入系统提示词、改变模型选择、上下文、工具顺序、token/时间预算、任务准入、审批、重试、并发、验收或交付。现有 DSH 原生配置、协议、工具错误和 DD02/ED04 安全门仍独立处理真实失败；仅记录新画像不产生新的限制。画像缺失、过期、冲突、导入失败或记录服务故障不阻断正常工作。记录不是硬安全审计、事务 journal 或独立业务验证的替代；后者原可靠性不变。

| V1 资产 | 记录内容及边界 |
| --- | --- |
| public profile pack | Models.dev/LiveBench 等经逐项许可核实的原始模型规格与评测、benchmark 版本/单位/覆盖/条件/来源/许可/摘要；外部原始快照只读，离线导入 |
| local model binding | enterprise partition、opaque routeRef、provider/modelId、已知 revision/config generation/effort/host/tool/Skill/SDK 版本、identityMatch、来源、未知项；不猜真实模型或量化 |
| verification observation | 已获准的合成检查 ID、版本、真实 pass/fail/invalid/cancelled、耗时、条件、证据引用；不凭小样本验证公开分数 |
| task observation | taskKind、operation/attempt opaque ref、实际 model basis、host/Skill/tool/SDK 版本、已观测输入输出 token/总耗时/调用及重试次数、可证独立结果/失败分类、人工干预若可证；缺失标 unknown，不保存模型推理文本、prompt、工具参数、原始企业数据、凭据或完整代码 |
| read-only view | 公共证据、核验差异与按模型配置/任务类型的实际样本统计；区分任务完成、模型调用结束、独立验证通过、人工取消、权限阻断及环境异常，不按自报结果判成功；不输出策略/模型优劣等级 |

候选私有接口：`ModelEvidenceArchive.read(query: VerifiedEvidenceQuery): Promise<Result<ModelEvidenceView>>`；受控进口 `importPublicPack(approvedPackRef)`、已有 `LocalEvaluationPort` 仅用于用户批准的核验；内部 `recordObservation(observation: TrustedModelObservation)` 由可信事件收集器调用，非用户/模型工具可任意写入。不实现 `assess` / `TaskCapabilityAssessment`。纯事实投影不推导执行策略。基于现有 SQLite/可信事务维护 immutable public snapshot、local binding/evaluation run、observation 及按需查询聚合，不新增服务/数据库、复杂队列、仪表盘或全量遥测管道；不机械新增独立表，可复用已有 owner receipts/索引与已批准持久化。真实运行记录由可信 bridge/owner 读取可用 metadata、明确对应实际 model call/attempt；同一任务换模型分段记录或标 mixed，不归因单个模型；若宿主无法提供可信路由或结果，保留 unknown，不根据默认模型或输出文字填值。事件去重 key=enterprise + owner/attempt/event identity（有界生命周期）；同键冲突记诊断而非覆盖。仅授权事件/范围、记录大小/频率/配额/保留期限控制，默认本地、不向公网或项目仓库汇总；允许管理员关闭可选采集/按批准策略清理，记录完整性说明包含采集关闭、丢弃、未知字段、覆盖样本数和时间范围。写入通过现有可信 owner 持久化并与正常任务提交解耦，使用有界缓冲或可重读既有 receipt（真实可用时）；压力/IO 失败丢可选记录并显示不完整/诊断，不延迟业务完成或模型调用，不保证记录不丢。避免重新发模型请求填缺口。安全/独立验收必要记录不允许随此开关关闭。读取也受 DD02/企业数据隔离授权。

后续版本审查：这些观测只支持描述性统计、故障分布和研究假设，不能证明画像导致成功或失败（模型配置、任务难度、使用者、权限、工具及选择偏差混杂）。只有存在可重现、频繁、有价值的具体问题，且有足够适用数据时，才另行提出策略 ADR，按上方收益复审进行受控留出 A/B、成本与正确性检查；也可永久不增加决策层。不默认授权跨企业数据汇总/外传，不承诺固定版本上线。首版验收增加非干预性回归：同配置、同任务、相同原生输入/工具集合/预算/权限、固定模拟模型及事件轨迹，记录开关/不同画像包/无包/画像损坏或写入故障不改变执行请求、合法工具路径、批准/失败结果；确认观察附加开销在实证批准预算内，默认无额外推理或公网请求；授权核验只作用于隔离合成环境；重复事件不重复统计，缺失/取消/混合模型归因正确，私有隔离与禁敏感字段。无真实宿主/性能/离线导入/测试证据，仍为候选详细设计，非工程 Ready；保持 FR、T02、已批准 Adapter、既有任务授权不变。确认后回归主线。

**V1 被动观察策略的工程细化（2026-12-09，Proposed parameters）**：基准 [acdefd7](https://github.com/LordVenatagon/dsh-worknerve/commit/acdefd7d94774507bdde45879728521be1abde2f)。观察与决策分离已确认；此处是首版具体承接，不承诺用户安装版本或性能实证。范围仅有可信 WorkNerve operation/attempt attribution 的 Inspector、Builder、Evolution、语义/个人策略候选，以及明确授权关联的相关 turn；普通 DSH 聊天、其他插件、无合法归因会话、确定性 Adapter sync 不作为模型任务样本。不能仅凭 session 已绑定某需求就采集其全部对话。沿 CTX-01C/02 的真实执行锚点及当前授权，跨 turn 的归因由 owner 控制，不由模型自报；仅对收集获准的本地数据进行观察，无默认外传、无历史全量回扫。

公开/实际源码依据：固定 DSH da0d9842537f4ce472691d53ad9467eaa5a0b0a8 [SessionEventMap](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/core/session/src/types.ts) blob 07afd79c6f1b6b2fae6e8e59489cfedbc06fc3a7：request/header/config、request/context（仅变化时）、assistant/message（usage 可选）、assistant/attempt（失败/取消/重试等未产生 surface message 的 settled stream）、tool/call、tool/result、turn/end；[session/event](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/core/session/src/index.ts) blob 11f43ce8c517995571790d91b79462dd08f17d4b 是 emit，session/flush 是 awaited 并非观察入口；[session-telemetry](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/session-telemetry.md) blob 4b99fc8ff9b3d0ce9ff6b47e6c27de8c443f97dd 明确非阻塞 enqueue、best-effort、fork/restore 去重，且默认 capture body 为完整会话、redact 默认无规则、backend 每 context 仅一个。因此**不替换/接入默认遥测导出后端，不复制全量 session event/body，不用 llm/stream waterfall 拦截调用**；仅借鉴 non-blocking、scope 与 dedupe，优先原生事件白名单读取必要字段。[TokenUsage](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/llm/llm/src/types.ts) blob 915769532472cee790ccf8931a744be761a2c198 的 input 是 uncached，cache read/write 分开，total 可缺；[AssistantStreamRecord](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/llm/llm/src/assistant-stream.ts) blob 0723593d70439cd03f4969d18bc434569ef52bd7 含 text/reasoning/args 与计时。V1 不保存、不逐 token 扫描这些正文；没有现成可信 timing/usage 则留 unknown。以上静态证据不证明旧 DSH 版本可用；接入不支持时仅记录 owner receipt、明确覆盖不足，不另造拦截/全局遥测。

| 观察切点 | 输入权威 | 最小输出 |
| --- | --- | --- |
| owner operation start / attempt | ED02/04/07 / CTX 可信归因及本地采集许可 | operationRef、attemptRef、taskKind、已知客观范围/复杂度（例如明确 capability 数）、开始时间、tool/Skill/SDK/host 版本 |
| request/header / request/context 与已证真实调用关联 | DSH 实际 prepared route / session metadata | 仅允许 provider/model/effort 等安全字段、本地 opaque route/config ref；变化事件不计作调用；无法证明实际 dispatch 使用的 route 则 unknown |
| assistant/message / assistant/attempt | 每个真实 settlement（同一 attempt 不从多个 feed 重算） | 调用结果/中断、已知 usage；失败 retry 计入尝试，不把 step/turn 数当调用数；无法见到 provider 内部 retry 则计数覆盖 partial |
| tool/call / tool/result | DSH 实际 tool callId 与结果；WorkNerve 可信工具结果 | 请求/结算/错误/未完成数量、获准工具类别；不存原名称自由文本、arguments/results/meta/error reason；错误 code 只用本地固定映射 |
| turn/end | 实际宿主结束原因 | turn ended/failed/cancelled，不等业务完成 |
| owner outcome / independent validator receipt | ED04 或对应合法 owner 的提交结果 | 完成/失败/取消/待核实/独立通过等分别记录；合法人工修订/确认事件按可见事实计数，未知非零/非已完成 |

状态：operation/attempt 在 authorized-start 后记录 observed-running；完成事实由 owner receipt 给出 completed/failed/cancelled/blocked 或 unknown/interrupted。独立验证以 exact artifact/report 或 owner receipt 相关联，不以 turn success 推断 pass；迟到验证只补对应 attempt，不能改其他任务。单 operation 含多个 attempt 分开；同一 attempt 路由变化按可证 segment 汇总，无法分配时 mixed/unknown，不把最终结果或耗时全归末次模型。收集开始晚、丢记录、重启、采集关停及未获准都可能产生 partial，禁止倒推完整。只统计本次生命周期获准的新 own event，不重计 fork seed/restore prefix。身份 dedup：tenant/permission partition + opaque local session ref + formatVersion + event.seq；owner receipt 按 owner namespace/attempt/receipt id，严格 typed key，不以时间/正文哈希去重；相同 key+归一化内容无操作，不同内容标 conflict/partial；确切的关联边映射保留在获准分区，既有收据需要删除时不保留可反查受限信息。

```mermaid
sequenceDiagram
 participant O as WorkNerve owner
 participant H as DSH native
 participant C as Scoped passive collector
 participant S as Local evidence writer
 participant V as Independent validator
 O->>H: normal authorized task
 O-->>C: verified operation and attempt attribution
 H-->>C: allowlisted settlement metadata
 C->>C: verify observation scope and enqueue bounded DTO
 C-->>S: asynchronous batch, dedupe and persist
 H-->>O: ordinary execution outcome
 O->>V: existing validation path
 V-->>O: exact outcome receipt
 O-->>C: permitted outcome metadata
 C-->>S: append / link evidence
 Note over C,S: optional failure/drop does not alter normal execution
```

私有数据契约（复用 DD01/02 trusted scope/Result/formatVersion，非 rc.2）：
```ts
interface TaskObservationSummary {
  formatVersion: number;
  operationRef: string; attemptRef: string; taskKind: string;
  basisRefs: readonly string[]; // one, mixed or unknown
  startAt?: number; settledAt?: number;
  outcome: 'running'|'completed'|'failed'|'cancelled'|'blocked'|'unknown';
  validation: 'passed'|'failed'|'pending'|'not-applicable'|'unknown';
  coverage: 'complete'|'partial'|'unknown';
  modelAttemptsObserved: number;
  toolRequestsObserved: number; toolSettlementsObserved: number;
  tokenUsage?: ObservedTokenTotals;
  manualInterventionsObserved?: number;
  evidenceRefs: readonly string[];
}
```
Counters 为 observed lower bounds，coverage 针对特定来源/生命周期，而非证明所有 provider retries 可见；另记录每指标 valid count/unknown count、unit/version/source、缺失/丢弃原因。Token 采用 DSH 原始口径：uncached input/cacheRead/cacheWrite/output 分开累加；仅确认同一 source 的 total 口径一致才合计，reasoning 可能包含于 output，不能重复相加，未返回 usage 的 attempt 不填 0。时间以同生命周期 monotonic 测量 duration，UTC timestamp 用于时间范围；端到端 task duration 包含等待/人为核实，不能当模型生成耗时；并行工具的耗时不直接相加当 wall time；无现成可证首 token/生成计时则不算 TTFT/TPOT。失败分类只记录 observed model/protocol/host/tool/permission/validation/network/unknown 层，非自动根因断言。统计按 taskKind/实际 basis/版本/时间与客观任务范围分组；业务通过率分母显示已独立判定样本数，另报所有已开始、取消、阻断、pending、unknown 和 dropped，避免选择偏差。无样本不给百分比，无可比组不排名。真实观察不做推断或因果结论。

存储与资源候选初值（不是承诺/门槛）：公共许可包压缩目标 ≤5 MB，独立更新，保留当前及一个仍获准前版；解压输入需单独硬上限与 path/record/bytes 校验（初始 25 MB，合理需求重新审查，禁 zip 路径逃逸/嵌套执行文件）；公开数据历史以发布版本追溯，不带全文回答/大题库。私有 observation 只保存归一化小 DTO 与 task summary，复用现有 owner receipt 可查询的部分；初始 queue 2048 items 且 ≤4 MiB、单条 ≤2 KiB，双重有界，热路径只做 O(1) 白名单拷贝/计数/入队，禁止 DB/IO/全量 clone/stream scan/await/LLM。若不满足安全/容量，直接丢可选观测，独立有界 drop counters/区间，不能回压业务。初始批量 ≤128 items 或 ≤1s 触发，由原 trusted persistence writer 的低优先级短事务写入，实际锁占用/等待需测，忙/故障有界重试或丢弃；不另启 SQLite 竞争 writer，不挂业务事务或 session/flush。初始私有记录保留 90 天/100 MiB 逻辑配额（含索引估算；DB/WAL/物理文件实际占用单独监测），满足先到的限制，按获准策略批量淘汰最旧观测/必要派生统计；不保留已撤销许可的内容、不改变原 owner 业务数据/审计保留。示例 100 task/day × 1 KiB summary + 1000 normalized event/day × 0.5 KiB ≈ 600 KiB/day、90 天约 53 MiB（不含索引/DB 开销）；实际次数与字段大小不确定，先实现有界再调参。聚合查询按需，不永久保存逐 token 记录、不全库扫描阻塞 UI。默认仅已明确启用 WorkNerve 私有观察授权范围，管理员/用户可按政策关闭；关闭/撤权立即停 admission，已排队按当前记录权限重验，取消不合法记录并依原保留政策处理已有数据。开启不追溯历史；故障恢复不重放模型调用。不开自动校准、上传/同步企业私有画像、后台报告或策略触发。可选采集的成功/丢失不进入 canonical fact journal/Reactive/Perception 业务事件链，不以模型故障制造业务风险；原强制审计、权限与独立验收独立保留。

独立验收候选：O1 普通聊天/未授权/关联但未归因不采集；O2 mock 固定原生请求和实际工具/owner 轨迹，开启/关闭/空包/坏包/写入故障输出相等；O3 request/context 变化、两次 assistant 尝试、工具重试、独立验证失败、跨模型、重复 seq、fork/restore、晚到 receipt，按预置样本得到正确计数/状态；O4 缺 usage 不填零，cache/reasoning 不重复累加，分母明示；O5 队列满、DB busy、crash、撤权、保留淘汰，业务不等待且观察报告显示缺口；O6 无公网、无额外推理，扫描持久化/内存队列/日志无秘密、prompt、工具参数/结果、企业内容；O7 真实相同 DSH/模型/固定合成任务对照观察 on/off，测 CPU/RSS/DB/WAL/主线程长任务/端到端延迟，候选目标热路径 p95 ≤0.5ms（不含原宿主自身工作）、正常业务耗时回归 ≤2% 或不超预先批准可测预算，测量噪声或不满足时先降采集/批量或关闭，不以虚构百分比宣称通过。数字、真实模型可观测字段、版本及隔离未验证，待工程实证；当前范围已确认，详细参数候选，不新增工程任务或 FR。

独立验收候选：隔离公网 DNS/网络路由，安装仅含获准离线依赖及数据，验证导入、首次启动、公开数据读取、内网模型合成探测、任务策略、重启均不发起公网访问（含 optional tool 的下载/遥测；不能把本项当 DSH 全宿主已通过）；无任何公共缓存仍能保守使用内网模型和已批准 Adapter；同名不同企业部署记录独立；未知/旧评测不阻断确定性运行；损坏/越界数据包拒绝且保留有效旧版本；公网恢复不自动外发；内网端点不可用时智能任务 checkpoint 可恢复。复用原独立验证与权限/FR，不另设发布门槛。未实测宿主、断网、模型、第三方依赖或数据包；具体文件名、包签名实现、样本及阈值为候选工程设计，当前不创建新任务或扩大授权。确认网络隔离原则后回归跨模块契约审查主线。


### 3. 企业知识和个人策略的交互及反馈分流

```mermaid
flowchart TD
 I[User expression / Runtime diagnostic / Agent observation] --> T[Typed feedback classification with evidence]
 T --> B[Normal source fact change: DD-05/C08]
 T --> R[Operational error: ED05/06 recovery]
 T --> S[Possible semantic or capability issue: ED07 case]
 T --> P[Personal intent: PER-002 proposal / preview]
 B --> X[Reactive / Context]
 R --> X
 S --> E[Authorized evidence verification / impact plan]
 E --> A[Independent validation / maintainer approval / exact release]
 A --> G[C08 guard / correction / runtime verification]
 G --> X
 P --> U[Exact trusted confirmation / Profile CAS]
 U --> X
```

应用分流不是模型输出的权限；可用确定性 diagnostic/category、用户明确操作或受限结构化模型候选；未知/歧义保留待核实，不强制每条信号调用模型。一个表达可拆多候选，不能把个人确认当企业修订批准。真实来源变更走 DD-05/C08，401/403/429/断连走既有恢复与权限核实，疑似状态映射错误/结构漂移走 ED07，个人提醒偏好走 DD-06/PER-002。未核实反馈不隔离；已确定校验失败或获准核实错误才触发 guard。不能从本地用户意见反写源正式事实。个人规则预览沿 DD-06 §2.1 的授权 basis/精确候选 digest/expectedVersion/expiry/可信确认；模型不能编造匹配数量，企业知识修订不重置 Profile。允许直接明确的个人对象操作，不新增统一审批步骤。正常业务发生变化按已确认规则自动计算。

### 4. 接口与本地事务承接

复用 T05 CatalogProvider/CatalogService/IdentityBindingService、ED06 AdapterManager、ED07 FeedbackController、C08 guard/correction 契约，不重新声明公开协议。以下为可信应用用例的调用组织示意（非新公共 ABI）：

| 用例 | 复用 owner/port | 必须保证 |
| --- | --- | --- |
| resolveInstall / installSelected | CatalogService.resolve + ED06 inspect/install | 当前资产许可、pinned locator、exact digest、独立信任及安装确认；下载/解包限额；无脚本、无动态依赖 |
| configure / enable | IdentityBindingService.verify + Manager | 真实账号与 scope、当前 epoch/generation/trust，baseline 不使用异账号水位 |
| proposeFeedback / triage | ED07 submit/triage | caller/partition/evidence 当前授权、exact request receipt；不更改正式事实、不自动发送 |
| previewExport / confirmExport | T05 §5.6 | 当前目的地政策、允许字段、digest、caller、expiry 与 fence 绑定；默认获准本地报告或人工提交 |
| planImpact / submitRevision / verify | ED07 Controller + independent Validator | 精确 group/descriptor/digest、evidence basis、预先定义 oracle、获准维护者批准；不自动发布 |
| upgrade / correct / verify affected groups | ED06 Manager + C08 Coordinator | generation / guardVersion / epoch / base revision CAS，已知错误不可回滚，恢复只解禁已验证范围 |

私有存储复用 T05 §5.4 asset_space_connection/account_binding/auth_partition/catalog_cache、ED06 installation/adapter_instance/lifecycle_journal、ED07 FeedbackCase/Revision/ImpactPlan/verification receipt、C08 KnowledgeGuard/correction receipt、DD-01 command receipt/lineage/commit journal；仅对新增应用引用或索引作必要物理调整。预览引用及审批/导出 receipt 保留精确 digest、适用版本、主体/目的地、当前 policy/fence、有效期、状态；无授权不显示证据引用存在性或生成可转移文件。网络/模型/下载/验证均在事务外，可信短事务核验 fence、版本、receipt、合法状态转换并提交；同请求同 digest 返回已存安全 receipt，异 digest 拒绝，unknown commit 查 receipt。外部发送未知不能盲重试，手动提交不代表远端已接收。候选/报告仅保留获准必要字段，跨成员汇总不反查个人原始业务数据、偏好、日志或对话。系统不新增遥测、自动历史扫描或对外发送默认权限。

### 5. 精确知识修订、升级及失败恢复

```mermaid
sequenceDiagram
 participant F as ED07 feedback / review
 participant G as C08 guard coordinator
 participant M as ED06 Manager
 participant R as Runtime correction
 participant D as Data transaction
 participant X as Reactive / Context
 F->>G: Verified invalid group + exact evidence
 G->>G: Fence invalidate / quarantine
 G->>X: Block affected reads / delivery; cancel stale basis
 F->>M: Independently verified and approved D2
 M->>R: Activate exact D2 / new generation
 R->>D: Correct authorized source evidence with CAS
 D-->>G: Atomic correction receipt + lineage
 alt same current basis and independent output verified
 G->>X: Release verified groups / rebuild lawful projection
 else failed / conflicting / revoked / missing evidence
 G->>X: Retain unknown / quarantine; reopen case
 end
```

guard clear/quarantined/correcting/verified 遵 C08 §5；图不是第二状态机。确认错误先可信线性化阻断旧读/提交/待发送结果，持久化失败继续 fail closed；未确认候选不能成为 guard。升级是制品切换，纠偏是数据解释更新，两者不可互代。新制品启动不等于修复；可信纠偏在隔离下提交并保留 lineage/receipt，验证同一 current basis、合法授权、受影响依赖完整后 CAS 解禁。其他合法组继续，不以实例级 generation 批量否定历史；旧缓存句柄不能直接复用。业务事实新变化与重解释分开，纠偏不推进父采集水位、不覆盖更新来源事实；无法证明安全连续则重取当前授权 snapshot，不补发内部隔离 delta。可用旧版独立正确组须当前受信、兼容、权限通过；不得回滚已知错误或已撤销许可。成员 U 修复不代表 V 修复；离线/未升级不能承诺即时接收知识撤销。共享发布只传播资产/批准记录，不共享数据缓存或个人规则。

### 6. 贯穿实例与独立验收

复用 T06 E04 固定输入/权限/时钟：同企业 L/X/Y/Z 的 status=30 分别为已核实开发阶段完成、待代码审核、待测试验证、未知；D1 错将全部视为完成，用户反馈先候选，核实错误后隔离受影响组，L 仍可验证则继续。D2 独立回放、维护者批准、成员 U 安装并实际纠偏，V 未升级不算修复。U 同时明确只记录系统 A 成功部署、保留失败提醒，经 DD-06 预览确认 P2，仅本人变化。真实日期 12-18→12-20 有独立同语义源前后证据才恰一次 business change；修订不造虚假完成/退回；无证据 unknown。验收复用 T05 J01–08/KF、ED06 PKG-01–14、ED07 EVO-01–14、PER-002/P06、CTX X03/X05、FR/P2/EP；不造新的验收编号。独立 oracle 覆盖跨用户目录/账号/反馈隔离、恶意制品与路径、首次安装无授权、401/429 与语义漂移分流、未确认反馈无隔离、精确预览变化/过期拒绝、确认后撤权、同源值跨流程、真实事件与修订并发、升级/解禁各崩溃窗口、未知发送、D2 失败回滚限制、V 离线、模型不可用正常业务继续。依原 #10/#11/#12/#13/#14 及相关候选的实际授权和依赖；未创建或修改任务。真实宿主身份/秘密库/隔离、真实企业目录版本与信任、独立测试、实际 UI 及性能待验证。

本轮 DD-08 Proposed，仅归档于现有软件架构研究入口。未运行代码、独立 Agent 或 Mermaid 渲染，未改领域契约、工程范围或源代码；未声称 T05/T06 Theory Complete。收敛审查见 §7。

### 7. DD-08 结构性复审与工程接缝收敛（Proposed，2026-12-09）

用户明确 GOV-003 后回归主线。基准 2d86e3aa403a77d75e8184240e7d0c466257dcbd；已读 GOV-001/002/003、AGENTS、DD-08 §1–6、T05/T06 现行状态、ED02/04/06、C01–08、FR 组合审查、#9/#10 当前 issue、main 的 src/sim04/rules.ts（ae1d2fccafe2df3f99e30ab26bb1df9ddb038bf8）、runtime.ts（bc5a267de532a6f926723ffa96f1e5d40b2066f9）。#9 已关闭且任务正文明确原 SIM04 范围 Accepted、PR #15 已合并；实际代码有 RuleBundle/Decision、两企业规则、materialize、Sim04Runtime 组合 AdapterRuntime 与授权分区，但不是可任意生成、独立发布的正式企业 SDK 全量实现。#10 已 in-progress，任务正文记录独立 Validator 交接与等待 Builder 冻结候选/FR05 盲测；PR #21 是草稿引用，不将其当 main 或通过验收。本轮不访问隐藏 oracle、不介入在途测试、不要求重做已验收 SIM04。#11–14 等 open 不等于获准启动；以各任务实际状态及依赖为准。

**GOV-003 结构对照**：在仅 Connected Perception 及其第一大版本结构接缝范围，比较万能单 Agent（简单入口但混合审查/实现/批准职责、难独立验证）、多个独立角色 Agent（可隔离但多上下文、执行与恢复复杂，独立验收不必要求第二模型）、确定性低代码工作流（可重复但未知平台语义适配不足）、自研通用 Harness（重复宿主机制）、DSH 原生 Agent+三个专项入口/共享知识+可信 owner（保留非确定性认知与确定性运行边界）。首选最后方案；独立验证依据信任隔离而非 Agent 数量；不以原三入口的投入决定结论。真实评估发现语义任务或宿主限制使该结构失效时按 GOV-003/SKL-001 复审。不是提前冻结软件或授权任务。

**接缝核对与补齐**：§2.1 的九个工具仅为 Agent-facing 候选，不能遗漏用户/维护者可信操作，也不需为每个操作注册模型 tool。工程入口采用一个轻量应用 facade 装配原 owner，不拥有第二状态机。下面是实际最小调用组织（私有 DTO/命名候选，接口语义仍由原 owner 维护）：

| 操作 | 可信入口和原 owner | 返回及禁止 |
| --- | --- | --- |
| 用户指定平台、工作区及目标 | 本地可信设置/DSH 已验证交互 → Integration 解析 current actor、scope、permissionRef、approvedTargetRef | 授权引用，未授权仅建议；普通聊天文本不构成许可 |
| 观察、文档、只读验证 | inspect_observe 对应 ED02 execute 的 import/observe/verify-read，分别使用获准 inputRef/actionId 及模式；verify-read 须原许可/readSafety | 脱敏证据、限制、receipt；不开放任意 URL/CDP 端点 |
| 候选 Profile 和问题 | Agent 经获准工作区提交精确候选引用；Controller 校验 ED02 claims/questions，问题展示经授权投影 | 稳定 questionRef/证据摘要/影响；候选不是核实 |
| 核实业务问题 | 可信 UI 或经验证的原生交互→ED02 askHuman/review 语义；明确主体、问题及证据/适用范围的当前 basis | reviewRef；拒绝/未知/过期保留；不能作为权限或制品批准 |
| build/start/submit | ED04 BuilderController + 固定模板/SDK、真实隔离 workspace、可信 runner | buildRef/attemptId/exact source tree 和 artifact digest，候选冻结后修改须新 attempt |
| validate/review | 独立验收方控制 runner/oracle、ED04 report 与审批；应用显示 exact report/artifact/能力和限制 | 可获准诊断与 reviewRef；无隐藏答案，无 model 自批 |
| install/authenticate/enable | ED06 Manager、T05 IdentityBindingService、Broker 分别执行，明确 actor 与当前权限 | 安装/个人认证/激活各自 receipt；首次 baseline 独立可观察 |
| status/resume/cancel | 原 ED02/04/06/07 owner checkpoint、DD01 receipt；可信用户操作或已批准 operation 内允许工具调用 | 当前状态和合法 next actions；恢复重新核验版本/许可，取消 fence 后拒绝迟到结果，不自动重放真实操作 |
| feedback/revision/correction | ED07 原 owner + C08 guard/correction、DD03 invalidation | 分类/影响/候选/实际修复 receipt，不能把升级当修复 |

可信应用 facade 只组合现有调用及投影，所有 mutation 由各 owner 执行；不增加通用编排引擎。实际实现需有可查询的 operationRef 与 ownerKind，必要时保存 session 关联，按当前主体/授权分区过滤。UI 可以显示统一进度但不得覆盖 owner 状态。命令输入含 operationRef、action/attempt、expected basis/版本、必要幂等键，trusted caller 由宿主提供，输出使用原 Result、owner checkpoint、receipt 和最小诊断；不把客户端提供的 actor/approval 当事实。对模型交付的证据/diagnostic 和本地 UI 预览分别按 DD02/DD07 校验目的地与授权，不能通过工作区引用绕过。宿主无法安全实现可信确认时保留本地明确交互/手工批准路径；无法隔离通用工具/生成代码时阻断对应能力，不以 Skill 代替隔离。

```mermaid
sequenceDiagram
 actor U as User
 participant H as Native entry / trusted application facade
 participant A as Agent + scoped Skills
 participant O as ED02 / ED04 / ED07 owners
 participant V as Independent validation domain
 participant M as ED06 / Runtime
 U->>H: Select target and grant scoped permission
 H->>O: Create authorized operation
 H-->>A: Safe operationRef and task
 A->>O: Allowed observation / candidate / build
 O-->>H: Questions and checkpoint (authorized projection)
 U->>H: Verify exact question and evidence
 H->>O: Trusted reviewRef / resume
 O-->>A: Current allowed actions
 A->>O: Freeze exact candidate
 O->>V: Validate exact artifact
 V-->>O: Independent report
 O-->>H: Authorized review preview
 U->>H: Explicit authorized decision
 H->>M: Install then authenticate then enable
 M-->>H: Baseline / coverage / receipt
 Note over H,O: Resume or cancel via owner, not conversation text
```

图描述责任和时序，不新增跨域 wire 或状态权威。语义核实、制品批准、个人认证及启用分别发生；在原任务许可内可合并界面而非合并权限。失败出口沿 §2–6：关键证据不足 partial/blocked；构建失败新 attempt；独立验证失败保留安全诊断；批准过期/撤权拒绝；安装/升级中断按 journal；已核实错误持续隔离直到独立修复证据+CAS。日常运行不依赖 Agent/Skill。

**静态收敛及交接判断（非 T05/T06 正式 T-DoD）**：TD01 范围、TD02 责任、TD03 调用组织、TD04 失败/恢复、TD05 贯穿例、TD06 既有独立验收、TD07 结构选择、TD08 文档与任务入口均有候选设计证据；尚待用户审阅当前软件结构、DD09 实际交互/查询/订阅的接缝、跨 DD01–09 统一验收与独立接手复核。特别将 #10 已在途的盲测作为工程证据输入，不能因新增设计任意更改其已冻结 oracle、任务范围或验收标准；如后续证据显示新结构必要，按授权 ADR/后续任务处理。生产 SDK 提取、正式模板/runner、真实 DSH 能力和安全隔离、实际企业目录/认证/权限及性能仍未实证，分别依 #10–14 和已批准的宿主/企业验证安排；未复验 #9 CI、未测试任何代码、独立 Agent 或 Mermaid 渲染。当前 DD08 设计候选已形成闭合路径，仍为 Proposed / 静态审查，T05/T06 正式 Open，不宣称 Theory Complete 或 Task Ready。后续主线为 DD09 Experience & Workbench Integration，严格遵冻结 Atlas 4.5.6、DD04/06/07/08 的可信投影与交互边界；其后才做统一跨域验收及正式理论退出审查。无新增任务、代码或实施授权。



### Phase II-B 独立审计收敛（2026-12-09）

基准 40f9afe7d388191fe7b47c44599b660c87e6d7d6。用户在 IE-A01–07 整体方向确认请求后回复“继续”，按继续推进方向记录；具体新增接口、技术选型及工程授权不视为批准。原 ED02–07、C08、FR/P2/EP 不变。本节为目标架构细化与联合审查入口，不宣告 Theory Complete。

| 决策 | 目标方向 |
| --- | --- |
| IE-A01 | 企业知识逻辑独立，物理复用版本化企业工程；不建设第二知识权威、通用记忆或知识数据库 |
| IE-A02 | 能力驱动、证据缺口驱动；复用优先，Agent 提议、可信 Controller 执行，预算及证据闭合决定退出 |
| IE-A03 | 操作授权、业务核实、独立验证、发布批准分离；集中审查按精确 claim/digest/applicability/authority 逐项核实，未知不强制确认 |
| IE-A04 | 企业一次建设、成员独立安装及个人授权；复用 Git/registry/离线渠道，轻量目录而非中心服务 |
| IE-A05 | 不可变制品及精确依赖；安装、实例、授权、运行状态独立；升级新 generation，回滚不回滚业务事实 |
| IE-A06 | 反馈分流、确定性异常发现、lineage 影响分析、最小修订及独立回放；有限证据保留 |
| IE-A07 | 可信内核纠偏，修正不伪装真实事件；发布不等于修复，按实际授权范围及 ClosureEvidence 关闭 |

沿用本节原有详细时序、Skill、工具、工程样例及 ED02/03/04/06/07 权威契约。AcquisitionPlanner 与批量 ReviewView 仅为应用层派生视图候选，不新增持久权威或公开协议。缺口按 capability/claim、证据类型、阻塞范围及获准动作派生；重复无新增证据、预算耗尽、撤权、无可靠读取路径时停止或部分交接。批量确认逐项检查审查资格、精确候选摘要、证据访问、适用范围与冲突；旧确认不可批准新候选。模型差异只影响效率，不降低验证门槛。

```mermaid
flowchart TD
 U[Approved capability goal] --> P[Inspector / evidence gaps]
 K[Approved reusable knowledge] --> P
 P --> E[Scoped observation / evidence]
 E --> Q[Technical verification / semantic review]
 Q -->|unresolved| P
 Q --> B[Builder / exact candidate]
 B --> V[Independent Validator]
 V -->|failure| P
 V --> A[Authorized release approval]
 A --> I[Catalog / install / personal authorization]
 I --> R[DD05 Runtime]
 R --> D[Shared Kernel]
 D --> X[Context / Perception / Workbench]
 X --> F[ED07 Feedback routing]
 R --> F
 F -->|knowledge issue| M[Impact / minimal revision]
 M --> B
 F -->|runtime or personal issue| O[Existing responsible owner]
 D --> C[Actual correction verification]
 C --> F
```

反例与验收：同 status 不同流程不得共用错误解释；未知日期不得解释为排期；部分覆盖不得推导删除；批量审查不得覆盖未解决项；普通成员不得批准全局知识；候选变更须重新核实；撤权拒绝迟到结果；升级不得恢复旧业务事实；旧规则错误隔离后按 C08 纠偏；无合法历史证据则重读或 unknown；离线未升级成员不得宣称已修复。复用 INS01–12、GEN、PKG、EVO01–14、KF 及原发布门禁，不新建验收体系。无中心服务时离线即时撤销不可保证，信任有效期及已知撤销阻断按 ED06；具体期限和机制待实证。

T-DoD 静态审查：TD01/04/05/06 具备设计证据（本节原样例、时序及上述反例、ED 验收）；TD02/03 Open：DD10 联合核对 lineage/依赖索引、纠偏与真实事件并发、授权 fence、应用视图及 owner 接口；TD07 Open：实际 DSH Skill/tool/caller、浏览器/凭据、Windows R3 隔离及模型对照评估，未验证能力不得 Ready；TD08 Open：联合交接、完整性与独立接手验证。保留 #10 独立盲测、#11–14 暂缓状态及既有任务授权；不新建任务。未执行真实宿主、企业、代码、独立 Agent 或 Mermaid 渲染测试。后续 DD04/DD06 可并行独立审查，不代表本专项正式退出。
