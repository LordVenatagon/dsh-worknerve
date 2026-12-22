# WorkNerve — Agent Binding 与宿主桥接（DD-07）

[统一软件设计 / J06](README.md#j06) · [项目导航](../../README.md) · [完整讨论与原始图表](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/BINDING.md)

**现行阅读版 · 2026-12-10。** [J06 §5](README.md#j06) 的 F1–F5 已整体批准；下文原审计日期、Proposed/候选标题及图源保留以兼容原引用和追溯。它们不再表示 F1–F5 待批准，也不将原明确待实证、待详细设计或未来范围升格为已实现/已授权。具体决策边界与退出以 [J06](README.md#j06) 为准。

 本卷负责 DSH 原生 Binding、WorkScope、Attribution、双向 Locator、活动与实际交付证据。绑定不授予源权限，Agent 执行成功不等于需求完成。会话/运行/尝试与业务范围独立；实际 host sink 需要 H1/H2 实证，不能证实即阻断对应敏感交付。CTX-01–06 已理论完成，本卷 HB-A–D 收敛原则已纳入 F3 正式基线，J03 共享 receipt scope 优先。

**直接阅读路径：** DD07 §20：装配 → 身份和归因 → Locator/消费 → 活动与恢复 → 文件/验收。

**状态规则：** 本卷是相应详细设计唯一正文；现行已确认约束、审阅候选与待实证能力须区分。原领域权威、J06 的批准状态及 FR/P2/EP 优先。文档重整不构成 Theory Complete、Task Ready 或工程授权；原讨论中的基准、评审过程及历史替代方案以固定版本追溯。
<a name="dd-07"></a>

## 20. DD-07 Agent Binding & Host Bridge 软件详细设计（Phase II 审计候选已归档，2026-12-09；待确认，联合退出 Open）

**现行约束（T04 已理论完成；HB-A/B/C/D 软件收敛原则已批准）。** 以 [CTX-01A/B/C、CTX-02/03、CTX-04、CTX-05、CTX-06](../../BUSINESS-CONTEXT.md)、C08、PER、FR-08/09/10/11/13 与 J03 为权威。当前只做 DSH native binding/locator/minimal context/activity/evidence；后续第一大版本任务工作台、系统资产和协作执行复用接缝，其他 Agent/宿主支持第二大版本。非目标：第二聊天 UI、第二历史库、通用 MCP/ACP host framework、Agent Harness、任务编排/队列控制、企业写入、审批或全量日志采集。真实宿主与实际交付仍 H1/H2；不冻结示意接口。

[原审议过程及基准](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/BINDING.md#20-dd-07-agent-binding--host-bridge-软件详细设计phase-ii-审计候选已归档2026-12-09待确认联合退出-open)。

### 1. 职责与宿主装配

```mermaid
flowchart TD
 subgraph H[DSH native host]
 S[Session / Turn / Step / tool events]
 A[Native tools / natural pre-step]
 L[UiWorkspace / session navigation]
 E[Actual operation / artifact metadata]
 end
 subgraph B[DSH plugin Host Bridge - trusted boundary]
 I[Trusted caller / session identity / capability detection]
 O[Scoped observer / history / checkpoint adapter]
 T[Native tools / actual destination delivery guard]
 N[Authorized native locator]
 end
 S --> O
 E --> O
 I --> O
 I --> T
 I --> N
 A <--> T
 N --> L
 subgraph W[WorkNerve Binding domain]
 M[Binding Manager / WorkScope]
 R[Immutable Execution Attribution]
 P[Activity Reconciler]
 V[Artifact Evidence Association]
 J[Session reverse index]
 M --> R
 M --> J
 R --> P
 R --> V
 end
 O --> R
 O --> P
 O --> V
 J --> N
 T --> C[Authorized Business Context]
 M --> C
 P --> K[Trusted Transaction / observation commit]
 V --> K
 K --> C
 K --> Q[Reactive / Perception]
 Q --> UI[Workbench / future task view]
 UI --> M
 UI --> N
 C --> T
 F[Authorization / guard / fence] --> M
 F --> O
 F --> T
 F --> N
```

运行协作图不是 import DAG。DSH 拥有会话、Turn/Step、实际 tool/child/job 状态及用户等待；WorkNerve 只拥有本地关联、当前工作范围、可证归因、获准观察和证据关联。Host Bridge 放 dsh-plugin backend/client 对应真实宿主接口，worknerve/domains/binding 不 import DSH；通过 narrow ports 注入，SDK/UI 不持可信身份或执行句柄。Capability detection 按真实版本/API/权限分别声明 supported/unknown/unsupported、durable-history/live-only/snapshot-only；不以安装成功或文档推定实际能力。

复用已审上游固定 da0d9842537f4ce472691d53ad9467eaa5a0b0a8 的 [session](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/session.md)、[core](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/core.md)、[navigation.ts](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-workspace/src/client/navigation.ts)、Todo/Subagent/PromptContext/llm-streaming 证据（CTX-01B/C、02/03、04 有对应 blob 与反例；本轮重读仓库证据而非声称重验上游最新版）。现行用户实际 DSH 版本及 plugin API 未验证，不锁定方法签名；真实 host H1/H2/CTX-06 实证仍是门槛。

#### Phase II 候选：原生装配与可信边界（HB-A/D）

DSH Cordis 是宿主插件注册与顶层生命周期 owner；独立可信 Core 为 §14 DP-02 待证拓扑，Host Bridge 在受信宿主端、只持窄能力/授权 DTO。运行协作如下（不是 import DAG）；业务领域不 import DSH，共享 Runtime 依 §16 比较原生 TS/Effect，不锁定库。

```mermaid
flowchart TD
 subgraph Host[DSH host]
 B[Cordis / Session / Tools / Jobs]
 U[Client renderer / native navigation]
 H[Trusted backend bridge]
 C[Client adapter and slot]
 B <--> H
 U <--> C
 end
 H <-->|verified peer and narrow intents| K[WorkNerve Core owner]
 C -->|authorized facade| K
 K --> D[Binding / Context / Perception / Integration]
 D --> S[Data / Authorization / Reactive / Transaction]
```

真实上游固定 da0d984：[Cordis lifecycle](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/cordis-primer.md#L9-L45)、[extension cookbook](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/cookbook/extension-cookbook.md)、[slot observable](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-slots/src/client/renderer.ts)、[workspace client](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-workspace/src/client/index.ts)、[plugin manager](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/boot/plugin-manager/README.md#L14-L44) 确认 inject、disposer、原生 tool/hook、slot 与 bundle/HMR；Host 插件执行于 workspace sandbox 外，不把 Cordis scope/进程分离视作安全 sandbox。源码存在不等于当前安装版对第三方 plugin 公开或授权；核实 package exports/peer/engines.dsh、实际 profile/preset、权限与行为，避免 deep import/private URL/直接读宿主 DB/覆盖宿主代码。

能力记录复用 CTX-02/03 capabilities：每能力独立 supported/unknown/unsupported，加 evidenceRef、profile/build/plugin composition、ownerIncarnation、验证时点、durability/coverage；manifest 或 typeof 只能发现候选，行为验证才能标 supported。supported 仍不等于当前业务许可；读取、导航、交付实时验证真实 caller/account/workspace/route/retention/fence。运行拓扑、配置、升级、权限或 capability 变化使相应证据失效并重验；未知不能默许。身份/绑定/双向定位/基本活动/最小 Context 为 FR-10 核心；缺必要条件则相应验收 blocked，不降低门槛。Todo/child/job/FS 结构化结果等依实际支持渐进，不能因缺可选项伪造观察。live-only/snapshot-only 明示覆盖，不能报历史连续。MCP/ACP 不必建，其他宿主第二大版本。

### 2. 长期 Binding、默认 WorkScope、本轮 Attribution

三层数据独立：Binding 是显式持久多对多边，WorkScope 是一个会话面向未来执行的默认主目标及明确辅助目标，Attribution 是在真实 TurnAnchor 捕获的不可变归因。绑定不等执行、授权、关注、原平台关系或任务完成；没有绑定时合法显式 query 仍可用。第一代可绑定有意义的需求/阶段/系统/任务/缺陷等可解析对象，不增加上层业务管理 UI。首次明确绑定可同时选择主目标以减少操作；会话可无主目标，不从唯一边或模型文本推断正在工作。

```mermaid
erDiagram
 SESSION_REF ||--o{ BINDING_RECORD : links
 SUBJECT_REF ||--o{ BINDING_RECORD : links
 SESSION_REF ||--o{ SCOPE_REVISION : selects
 SCOPE_REVISION ||--o{ SCOPE_MEMBER : pins
 BINDING_RECORD ||--o{ SCOPE_MEMBER : version_ref
 SESSION_REF ||--o{ EXECUTION_ATTRIBUTION : starts
 SCOPE_REVISION o|--o{ EXECUTION_ATTRIBUTION : frozen_at_start
 EXECUTION_ATTRIBUTION o|--o{ HOST_OBSERVATION : proven_anchor
 HOST_OBSERVATION ||--o{ EVIDENCE_LINK : supports
```

图中 SESSION_REF/SUBJECT_REF 是可信引用，不复制宿主/Canonical 主数据；nullable scope/anchor 代表未知归因。PK 使用 §14 codec 及 CTX-01C：SessionKey=(hostSourceInstanceId,nativeSessionId, optional proven incarnation)，不使用 PID、端口、cwd、标题或用户自报；partition 与 session identity 分开，fork/import 不自动继承。subject=canonical EntityRef，不能按名称猜。复用现行 BindingRecord/ScopeRevision/TurnAnchor/Attribution/MutationReceipt/BindingPort，不另定公开接口。以下私有字段/索引为物理设计候选，归同一 store：

| 记录族 | key / essential fields |
| --- | --- |
| agent_binding | (partition,bindingId); sessionKey, subjectRef, status, version, confirmedBy/ref, validFrom/To, supersedes；partial unique active edge (partition,sessionKey,subjectRef) |
| work_scope_revision / member | (partition,sessionKey,scopeId,scopeVersion); explicit primary, supporting exact BindingRefs, policyRef, confirmation；不可变版本及 current pointer，primary 可因撤销为空（不伪造 ScopeRevision） |
| execution_attribution | (partition,TurnAnchor); nativeStartSeq, origin confirmed-scope/unknown, immutable scope ref/member versions, evidence refs；迟到事件不能用当前 scope 回填旧归因 |
| binding_mutation_receipt | 逻辑键为 J03 §6.5.4 的可信 command scope（partition、当前核实 actor/namespace、owner、operation）+ requestId；exact digest、version/result refs、safe receipt。复用 §14 command receipt/window 机制，非另一幂等权威；仅在同一可信 scope 内比较 requestId，不以 partition+requestId 跨主体/操作查回执。物理键及命名由工程按该行为选择。 |
| host_stream_progress | (partition,sessionKey,approved stream/capability); verified durable cursor/watermark, coverage, version, current fence, last accepted batch/receipt |
| host_observation | (partition,sourceOccurrenceRef); kind, qualified session/anchor/activation, sourceSeq/time/observedAt, origin, durability, approved metadata, evidence and digest |
| host_execution_view / todo_snapshot | derived authorized projection and exact source basis; todo keyed SessionKey+write seq, snapshot-local item index；非企业任务实体 |
| artifact_evidence_link | (partition,linkRef); CTX-05 candidate/linked/rejected/revoked, evidence basis/verification, exactVersionRef if proven, subject/anchor/source, lifecycle/version |

按 partition/sessionKey 和 partition/subjectRef 建双向索引，activity 按 approved stream/anchor/seq，evidence 按 subject 和 exact qualified version；所有分页、聚合、定位先授权。Scope/BindingRef 历史版本须在合规保留内可追溯，不级联删除历史；保留/撤权同 DD-01/02。不可变 attribution 不代表永久读取权。模型候选仅 propose，确认由可信明确 UI/host interaction 生成；proposal/digest/expected revision/actor/fence/expiry/requestId 绑定。提交在同一 owner transaction 进行 exact idempotent receipt、唯一 active 边、scope 指针/版本、必要失效及 receipt；旧确认或并发冲突重预览；同 requestId 异 digest 拒绝。解绑立即阻断依该边的新读取/交付；主目标撤销则清除未来默认 scope，不自动换目标；辅助边撤销则新 scope revision；不删 DSH 会话或企业事实，不停止执行、不修改历史归因。ACL 撤销与本地解绑分开。

```mermaid
sequenceDiagram
 actor U as User
 participant B as Binding manager
 participant T as Transaction owner
 participant H as Trusted DSH host
 participant C as Authorized Context
 U->>B: Explicit bind A and select primary
 B->>T: Confirm exact edge + scope v1 + receipt
 H->>B: Actual turn/start anchor T1
 B->>T: Capture immutable attribution T1 to v1
 H->>C: Native query with verified T1
 C->>C: Fixed A scope intersect current permission
 U->>B: Select B for future work
 B->>T: Commit scope v2
 H->>B: Late tool result from T1
 B->>T: Attribute using immutable T1/v1, never v2
 H->>B: Actual new turn/start T2
 B->>T: Capture T2 to v2
 Note over B,C: Revoke A blocks new A delivery even for T1, history attribution unchanged
```

TurnAnchor 以实际可信 turn/start seq 捕获，不能把排队输入、自然语言、UI 当前选择当开始证据；同一真实事件与 scope 变更须有可证顺序（可信 host callback 捕获/序列化或等价验证）。如果先后不确定，记录 unknown，提供获准会话级观察及静态显式 query；禁止猜历史 scope。已有 A 关联与权限仍有效时 T1 可继续按 A 固定范围查询；T2 才用 B，不能将 B 事实自动注入 T1。子 Agent 只有可证父因果及当前允许时继承收窄范围；同会话多个 Turn 不互相继承执行归因。无可信锚点不能宣称精确归因验收通过。

#### Phase II 候选：实际输入与执行归因（HB-B）

固定源码 [agent.ts L285–348](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/core/agent-loop/src/agent.ts#L285-L348)、[Inbox L280–344](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/core.md#L280-L344)、[pre-step L375–406](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/core.md#L375-L406)、[TurnBoundaryProjection L482–501](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/core.md#L482-L501)：turn/start 先于 claim；claim 包含全部 next-step 与在 turn boundary 的一个 next-turn；后续 waterfall 可 reject 或修改进入批次。Turn 开始不等于模型已运行/业务开始。MessageId 只证原生输入身份，不能自行证明业务意图。

归因复用 CTX-01C 三层，不增通用第四层。正常已选 A 且有可信范围顺序、实际输入无冲突时自动捕获 TurnAnchor+scope revision；切 B 只影响未来明确执行。目标变更与宿主边界必须建立可证顺序（受信 host 同步回调+已验证生效范围，或等价 admission receipt）。跨 IPC 的 getCurrentScope 或异步广播单独不足；不能用时间戳推断。若采用 host 同步范围镜像，切换请求、Core 持久提交、Bridge 应用/确认期间标过渡不确定；未证明与实际输入/Turn 的顺序时 unknown，不声称镜像已生效。可在无待处理/在途输入且可信边界确认后选择下一轮；不接管、清空或改排宿主 Inbox。实际 claimed/entered 证据、早期排队/替换/取消必须区分，最终 entered 证明缺失时不宣称实际处理。私有证据只保留必要 anchor、scope version、qualified message refs/coverage/顺序依据，不存 prompt 或全 Inbox。

```mermaid
sequenceDiagram
 participant U as User
 participant H as DSH Host
 participant C as Core
 U->>H: Enqueue M1 under A
 U->>C: Select future B
 C-->>H: New scope evidence
 H->>H: Turn start then claim M1
 H->>C: Actual anchor and input ordering
 alt Exact evidence for A or B
 C->>C: Persist proven attribution
 else Mixed or incomplete ordering
 C->>C: Unknown, suppress ambiguous automatic context
 end
```

A→B 旧排队输入不得归 B；同 Turn 中有冲突/未知 steering 时，原始 Turn attribution 不改写，后续活动精确归属无证则 unknown，暂停歧义自动 Context；不默认提升 B 权限、不撤销宿主已接受的 A 历史，不主动唤醒。后续显式查询仍须真实调用者、固定执行允许范围、当前授权/route，并遵 CTX-04；非可证明执行范围的敏感交付不得借静态查询绕过。初始捕获依据不足记 unknown；不依据后来的 scope 回填。子 activation 需独立可信父因果，继承仅收窄，父预算共享及子实际目的地重验。Fork 无自动继承。

原生定位已读 [navigation.ts L309–310](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-workspace/src/client/navigation.ts#L309-L310)、[replaceMain L567–601](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-workspace/src/client/navigation.ts#L567-L601)。latest intent 在异步 resolve 后、真实 openSession 前复查当前权限与目标；void 仅调用结果，不是成功证明，须实际 selection 证据。未授权/不可用安全处理，打开不自动执行或切换范围。

**GitHub 本机只读接续（2026-12-20）。** 按 [#5 本次授权](https://github.com/LordVenatagon/dsh-worknerve/issues/5#issuecomment-7886117120)和 [DD-05 的固定窗口](BUSINESS-DOMAINS.md#dd-05)，原生会话只看明确选定 Issue 的公开证据。安装版宿主会追加运行上下文，不能从最后一条模型输入判断用户选择。[原生桥](../../../packages/dsh-plugin/src/backend/native-agent.ts)在唯一已准入的 `user/message` 上检查单个文本块的精确指令 `核对 PR #138`，仅在本轮留存正整数编号。WorkNerve 不保存消息正文。工具仍无参数，页端不能发起来源查询。兑换单次凭单时重查会话、授权、原绑定与版本。只在当前快照中按 PR 首行直接引用核对目标。跨层或间接引用、无证据和窗口外使用同一受限提示。其余输入只读 2 KiB 内的摘要。Project 字段仅在授权工作台可见。

### 3. 双向定位及真实 DSH 消费

<a id="native-trial"></a>

**NextGen 合成试用的已实现子集。** [安装版复跑](../../../packages/dsh-plugin/README.md#在原生会话中核对交付依据)限隔离 Windows DSH 0.3.0-rc.4 Web、单一原生 owner 对应合成 A、临时工作区和本地固定响应。试用组合不注册外部模型，工具白名单仅有 `worknerve_current_business`。常规安装不实例化此组合。以下局部实现沿用本节约束，不冻结协议，不代替 FR、P2、企业授权或正式 Adapter 验收。

- 浏览器给出当前唯一 mainView 的会话及工作区定位符。宿主不能由定位符证明前台焦点，故同时显示会话、工作区和目标供确认。后端逐次核实 owner、同源、当前授权代次、唯一工作区成员关系及原生会话创建时间。主机命名空间取自隔离目录、原生会话目录与试用标记的文件系统身份。更换目录实体后不能取回旧关联。归档、子会话和不确定成员不可用。冷会话只查持久化头。定位后再看实际选择，打开会话不会启动工作。
- 可关联需求、阶段、任务。每会话至多 16 项，最近 32 个反向关联各显示最近 5 个实际观察轮次。当前只选一个未来主目标。确认票绑定范围、预览版本、命令和 60 秒有效期，宿主重启作废。SQLite 第 6 级迁移增加会话、关联历史、命令回执与轮次记录，沿用原 owner 和授权隔离。解绑或撤权后历史不再从当前关联入口暴露。
- [第 8、9 级迁移与同号任务](../../adr/0002-native-binding-continuity.md)保留身份、归属和可见性各自的证据。正反定位及活动只返回当前可核实的关联。本人可在会话标题“业务关联”中统一解除暂不可用的关联，不枚举受限对象，也不影响可用关联。新版本或旧库按公开会话修订保守预留名额，同版按本人已确认的操作更新上界。不得按隐藏数量区别处理新增。
- 只对有关联的本地会话订阅实时事件。将入队时范围修订、主目标边和连续可见区间与原生 `turn/start` 顺序核对，工具读取还要证实 claim、同一用户输入实际进入、步骤和原生调用者。切换前排队的输入、恢复时缺少入队证据的执行、冲突注入与其他未知来源不自动交付。未可靠归因的轮次不列为某项业务工作。没有观察到结束的已归因轮次在重启后显示结果未知。没有历史补采或子执行继承。
- 工具无业务参数。结果凭单只可在同一轮紧接的受控本地步骤消费一次，实际交付时再次核对来源版本、关联、授权、接收端与运行状态。已交给本地接收端的内容无法撤回，最终回复会进入该 DSH 会话历史。真实模型、任意插件组合和外部目的地保持关闭。

#### 同一轮如何选择内容、复核和确认已读

[原生工具](../../../packages/dsh-plugin/src/backend/native-agent.ts)从本轮已核实的用户输入选择读取方式。[会话装配](../../../packages/worknerve/src/composition/native-sessions.ts)从当前主关联取目标。工具调用者不能另传对象或授权。以下仅解释本地试用，沿用 DD-04 的投影和 DD-08 的纠偏决定。

| 用户操作 | 返回内容与限制 | 成功后推进的比较位置 |
| --- | --- | --- |
| 普通提问 | 选择目标及交付依据。需求排期摘要按 2048 UTF-8 字节预算组织，不展开文档、聊天或邻域 | `ordinary` |
| 明确要求[读取业务上下文](../../reports/WN-NATIVE-CONTEXT-READ.md) | 主目标必须是任务。按工作台授权查询父需求，再取 `taskContext`，核对父需求和任务编号。按投影自身预算检查，交付物仅含元数据与受控链接。拒绝时不降级成普通读取 | `task-context` |
| GitHub 试用中输入“核对 PR #12” | 仅核对当前范围内指定的 PR，编号不能授予访问权 | `pr:12`，与其他编号分开 |

**先判断整轮能否交付，再判断日期是否可信。** 授权失效、主目标不再连续可见、审查读取失败，或 R-101 仍有未应用的排期修订时，整轮工具读取停止。通过这些检查后，若排期待核、隔离、覆盖不全或旧数据冲突，普通需求摘要可保留获准的目标和状态，省略交付日及改期依据。完整任务投影还含父需求和派生日期，只删顶层日期仍可能传出旧计划。因此仅在 `turnScheduleCoverage` 为 `complete` 时交付；人工可比对待核依据不代表 Agent 可读取该投影。

```mermaid
sequenceDiagram
    participant H as DSH 原生工具
    participant S as 绑定会话
    participant Q as 授权查询与回执库
    participant R as 本地接收端
    H->>S: 签发时按本轮意图准备
    S->>Q: 核对目标、投影与同类上次回执
    S-->>H: 仅保留本次比较标记
    H->>S: 下一受控步骤兑现一次
    S->>Q: 重读并比较标记
    alt 读取失效或标记变化
        S-->>H: 不可用，不交给接收端
    else 标记一致且本轮仍有效
        H->>R: 请求接收
        opt 上下文接收回调通过
            H->>S: 再取授权投影并核对标记
        end
        alt 接收通过且复核仍有效
            S->>Q: 事务核对前序并写入本轮读取
            Q-->>H: 仅提交成功才确认已读
        else 拒收或复核失败
            S-->>H: 不推进比较位置
        end
    end
```

同一关联边和连续可见区间内，`selector` 区分上表三类读取。比较标记还包括工作区 `version`、`digest`、审查修订 `review` 和同类前序轮次 `prior`。即使版本号相同，另一轮已先提交同类读取也会使旧标记失效。签发不持久化待发送正文。拒收、迟到、重放或事务失败均不得推进该位置。宿主报告 `completed` 只说明执行结束，不能补写读取，也不能证明用户看过内容。

**复验 [#150](https://github.com/LordVenatagon/dsh-worknerve/issues/150)。** 按[安装版脚本](../../../tests/host/dsh-native-session.mjs)的 Cedar 纠偏场景，先复现第 7 次来源修订把测试环境日期 20 日误报为交付日，正式交付仍为 18 日。待核和隔离时分别请求完整任务上下文，均不得交付或记为已读。工作区第 3 版纠偏恢复 18 日，改期和未读均为空。普通问答不出现 20→18，任务上下文恢复可读。继续采集至来源修订 8，工作区第 4 版正式计划改到 22 日，改期和未读各一条。先读取第 4 版任务上下文，再问普通改期，仍应只看到 18→22 和 CEDAR-8。若答“无变化”，说明两种读取共用了进度。另用[会话集成测试](../../../tests/integration/nextgen-native-session.test.mjs)在接收回调中撤权、让同类后发轮次先提交、重放旧凭单，逐项检查旧请求不能写入回执。安装版步骤见[复跑说明](../../reports/WN-NATIVE-CONTEXT-READ.md#验证)。

#### 双向定位与宿主导航

```mermaid
flowchart LR
 W[Workbench selected stable business ref] --> Q[Authorized listBySubject]
 Q --> L[Resolve current native SessionTarget]
 L --> H[DSH native openSession]
 H --> S[Actual original session]
 S --> B[Authorized listBySession]
 B --> V[Resolve current business locator]
 V --> W
```

后端当前校验业务对象/边/宿主 session 许可，前端仅接收允许的稳定 target 或安全 unavailable/loading/archived/unsupported。Native UiWorkspace.openSession(target) 为 CTX-01B 固定源码候选，void 不等导航成功，需观察真实目标；禁止猜固定 URL/端口、自动 resume/prompt/fork，无法证明安全导航则禁用。快速 A/B 导航 latest intent generation 防迟到 A 覆盖 B；失败保留原观察位与安全说明。反向跳转沿 Atlas 现有 stable ref/locator/返回栈，按当前授权解析可见路径，历史可按需打开；不泄漏无权对象/会话数量、路径。打开会话不自动切 scope，打开业务对象不自动 bind。

Native tools 复用 CTX-04 AgentContextPort.getCurrentContext/queryBusinessObjects/getEvidence（changes mode 复用第一个），不添加默认 MCP server。Host caller adapter 从真实宿主 session/turn 与 route/retention 核实，Agent 参数仅 request，不能指定可信主体或权限。默认非敏感固定工具引导+按需查询；可选自动摘要仅自然发生的 pre-step，符合 DD-04 ContextChangeIndex、当前固定 scope、预算和 DD-02 实际 handoff fence；不调用 steer/followup 或预排敏感 inject，不吞原 host batch/改变执行顺序。正常已有许可不逐消息弹窗；首次/扩大范围或真实目的地政策要求重新批准时确认。PromptContext、tool/result 可能持久进入 DSH 历史；禁止无法满足企业保留/再次传输要求的数据进入宿主，允许本地获准 UI；WorkNerve 不接管 DSH 全局历史/模型请求，也不承诺撤回。接受 receipt 只证已发生 handoff 阶段；未知不盲重发、不自动唤醒模型。实际路由、保留、确认与 handoff 仍须 H1/H2 验证。

### 4. 活动观察、可靠恢复与证据

沿 CTX-02/03 HostObservationPort.capabilities/snapshot/history/follow、HostObservation/HostBatch，不另创执行协议。Host Bridge scoped feed 只观察获准相关会话，kind→approved metadata typed allowlist；不默认复制 prompt/reasoning/raw tool arguments/results/command/完整日志。真实执行身份：TurnAnchor、StepKey=start seq qualified Turn、tool call=qualified step/call id/call seq、child activation=verified runId namespace（必要时经证 incarnation）；不能按文本、时间、工具名推断 retry/causal link。Todo whole-list replacement，仅 snapshot-local index，不稳定跨版本 ID；completed/total 是 Agent 计划自述而非业务进度。未支持 todo/child/pause 等明确降级，不强制生成额外计划或模型调用。

```mermaid
stateDiagram-v2
 [*] --> ObservedOpen: verified turn start
 ObservedOpen --> Completed: native completed
 ObservedOpen --> Cancelled: native aborted
 ObservedOpen --> Failed: native error
 ObservedOpen --> Blocked: native blocked
 ObservedOpen --> Limited: max tokens
 ObservedOpen --> Interrupted: recovered interruption
 ObservedOpen --> Unknown: lost coverage or unsupported reason
 Unknown --> ObservedOpen: verified current open
 Unknown --> Completed: verified terminal
 Unknown --> Failed: verified error
 note right of Unknown
  Other terminal outcomes only with exact evidence.
  Liveness and pending interaction are independent.
 end note
```

不能将 open log 等同 live running、断连等同失败、idle 等同成功、blocked 等同 pending approval。真实 pendingInteraction 仅通过原会话处理，WorkNerve 不复制批准按钮。host event 内存 post-commit 与物理 durable 不等价：provisional activity 可按明确质量展示，只有可证 durable watermark 才推进可靠历史 cursor；无可靠历史/连续性则 baseline/history-only 或当前观察，默认不造新 durable arrival。fork-seed/inherited/repair 不能当新执行；同 seq 异 payload 冲突隔离，不能猜新 identity。per partition/session/stream 串行或等价有序处理，独立流可并发；bounded queue + subscribe/snapshot barrier+ durable reconciliation，overflow 标 gap、回到合法 baseline，不能阻塞宿主生成或补扫全历史。过滤后的 source seq 跳号不一定 gap，需可信 coverage/cursor。原子提交 accepted observation/receipt/eligible checkpoint/derived invalidation（§14/16），失败不推进；dup exact digest 幂等，unknown commit 查 receipt。Host restart 重新验证身份、权限、capability、durable prefix，隔离未证 provisional tail；撤权优先停止观察/交付、invalidate current view，不修改宿主 log；host 停止不承诺常驻。rc.2 agent.activity 仅合法 subject/sessionRef/state/TimeFact 等封闭 schema 投影，未知归因留私有会话视图，不添加 runId/todo 等字段、不假造 subject 或复制所有 bindings。

```mermaid
flowchart TD
 H[DSH operation metadata / exact anchor] --> O[Qualified host observation]
 O --> L[Evidence association]
 A[Git / PR / CI / deployment Adapter] --> D[Canonical authoritative source facts]
 D --> L
 U[Explicit user link confirmation] --> L
 L --> C[Authorized evidence projection]
 C --> P[Perception / Workbench / Context]
 D --> F[Formal business state]
 F --> P
```

CTX-05 evidence tiers：Agent claim/Todo、actual host operation、independently verified artifact/hash/structured check、authoritative source CI/PR/commit/deploy、formal enterprise completion 分开证明，不是自动信任升级阶梯。工具返回 success 不证测试通过（shell 非零 exit 可在普通 tool result、后台 job ID 仅 admission）；path 非内容版本，repo/worktree/target/attempt/env/commit exact versions 区分，K1 与 K2 不等价。经 source identity/结构化真实关系或可信人工确认链接；标题、分支名、时间邻近、模型 URL 仅候选。人工确认只确认关联不认证证据；不盲扫 FS/repo/其他会话，不发未批准请求；无外部 Adapter 时只展示允许本地操作及外部 unknown。真实活动和证据通过 Context/Reactive/PER 复用观察身份、事件分类及个人 receipt，不以 host unread 当 PER seen；执行完成不改正式 work.task.status，活动不自动触发 Agent 新 prompt。

#### Phase II 候选：原生 Job、Activation、Todo 与产物（HB-C）

实际固定源码：[Job registry](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/jobs.md#L21-L62)、[JobSettledData 与 JobOutcome](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/jobs/jobs/src/types.ts#L23-L87)、[shell processOutcome](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/shell/tool-bash/src/background.ts#L44-L67)、[SubagentRunInfo](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/subagent/subagent/src/types.ts#L99-L135)、[Todo](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/todo.md#L7-L32)、[fs mutationResult](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/fs/tool-fs/src/mutation-result.ts)、[persistence](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/persistence.md)（session/event 同步内存通知、append 可缓冲、flush 耐久保证；读取/修复/seed 不能当新实时事件）。

```mermaid
sequenceDiagram
 participant H as DSH Turn
 participant J as Native job registry
 participant O as Scoped observer
 H->>J: Register J1 with original owner and tool evidence
 J-->>O: job registered
 H-->>O: turn end
 Note over O: Turn ended, J1 remains independently observed
 J-->>O: job settled
 O->>O: Lifecycle ended, outcome only from exact evidence
```

Job key=(verified host namespace, original owner SessionKey, jobId)，registration/settlement 各自 occurrence；job/settled 可迟于 turn/end。缺 settlement 不造结束时间，producerReported 不独立证明资源释放；job completed 可 exit!=0，JobOutcome 有 exitCode 但 JobSettledData 没有独立结构化 exitCode；不能靠任意 stdout 或 detail 文本推断测试通过，实际可用结构化来源需验证。Activation key qualified runId，child Session 与 activation 分离；parentSessionId 只是 creator，不是具体父 Turn，冷恢复新 activation 不继承旧执行；迟到旧结算不覆盖当前 run。普通 fork/inherited history/repair 不生成新活动。Todo whole-list 无跨版本 item ID，列表下标只在当前 snapshot 有意义；不自动算业务进度或唤醒 Agent。fs/observed 携 provider FsVersion 与 ToolExecution，是操作证据候选；版本不自动等于内容 hash/Git SHA，须核实 provider/环境及版本语义；不扫描 FS、不复制 diff/source/stdout/推理或任意 tool meta。

```mermaid
flowchart TD
 H[Host operation / claim] --> L[Authorized candidate or observed evidence]
 R[Independent report for exact K1] --> L
 A[Adapter verified commit CI K2 attempt env] --> L
 L --> V[Exact version and relation verification]
 V --> P[Authorized local observation and Perception]
 A --> F[Formal authority resolution]
 F --> W[Business status]
 P --> W
```

证据的 claim、操作、独立报告、source record、正式业务状态是不同证明轴，不是自动升格阶梯。exit0 不能证明测试通过，匹配目标 K1 的测试不能证明 K2；CI attempt/environment 精确区分，同一发生只在身份可证时去重，补链/回填/知识纠偏不造新到达。用户确认 link 不是认证报告。活跃会话/后台 job/child 观察均经 scope allowlist；只用现有 CTX-05 ArtifactEvidencePort/HostObservationPort、Data/Context/PER，不新增 rc.2 字段/实体、正式企业写入、CI 或制品管理系统。UI 原位轻量活动与证据引用沿 Atlas，提醒由 PER 现有政策，Todo/Token 不当企业任务进度。无独立证据保持 unknown；未知不等失败。

实时观察与已验证持久历史是同一活动 identity 的不同质量，不产生第二 occurrence。仅可证 durability/coverage 才推进 reliable cursor；订阅/快照屏障、重复/乱序/overflow、gap 与恢复用 §14/16，不能强制每事件 flush 或阻塞 DSH。

### 5. 软件组织与工程接缝

```text
packages/worknerve/src/domains/binding/
  domain/
    session-key.ts
    binding.ts
    work-scope.ts
    attribution.ts
    execution-state.ts
    host-observation.ts
    evidence-link.ts
  application/
    propose-binding.ts
    confirm-binding.ts
    select-work-scope.ts
    capture-attribution.ts
    observe-host.ts
    reconcile-host-history.ts
    project-activity.ts
    link-evidence.ts
    list-bindings.ts
    resolve-session.ts
  ports/
    host-observation.ts
    binding-store.ts
    authorized-subject-reader.ts
    session-locator.ts
    evidence-reader.ts
  tests/
  index.ts
packages/dsh-plugin/src/
  backend/
    host-bridge/
      capabilities.ts
      trusted-caller.ts
      session-observer.ts
      native-tools.ts
      delivery-guard.ts
  client/
    session-locator.ts
    session-binding-component.ts
packages/worknerve/src/capabilities/  # narrow authorized binding/locator facade
packages/worknerve/src/infrastructure/persistence/ # binding and observation repositories
```

文件名示意；无额外 package/host framework，不机械建空目录。domain 纯 TS，application 经注入 ports 和可信事务；host native subscribe/resolve 等具体实现在 DSH plugin，由 Cordis owner 持有资源，Effect 候选仅内部执行；Host Bridge 不直接开放数据库。Binding 不 import Context 实现，Context 通过 WorkScopeReader 读取固定 scope；证据只经授权 reader，避免 Context↔Binding 循环。客户端仅原生导航/明确确认/获准 DTO；UI 关闭不释放合法 backend observation owner，插件 unload 先关 admission/delivery、dispose subscriptions、取消/核实持久义务。实际安装版本若缺核心身份/定位/基本活动/消费能力，FR-10 blocked 而不是改用伪会话或未经验证 deep link。

#### Phase II 候选：启动、重载与版本兼容

启动顺序：解析 approved bundle 和实际 DSH profile/版本/API→可信 Host Bridge 建立 capability 状态及 peer→Core 唯一 owner/当前授权/guard/恢复→注册或打开已验证的 narrow facade/tools/observer→client 绑定获准 DTO。未完成安全恢复时注册入口可以明确 unavailable，但不返回业务数据。UI 关闭只释放其订阅；backend owner 生命周期独立。停止/HMR：先关闭受控 admission/delivery、撤销旧 owner handles，再取消与释放 scoped subscriptions，持久义务按原 recovery/receipt 核实，有限 drain 或可信终止；旧回调/route/IPC 消息不可进入新 incarnation。不因插件卸载而取消独立 DSH 用户任务或删除历史；版本回退不恢复旧授权/旧 schema。Plugin Manager 更新恢复不是 WorkNerve 数据恢复证明。真实兼容矩阵按批准的实际安装版本/Node/OS/profile/preset/peer/loader/slot/打包与内网 npm 离线闭包记录，未实测不列为支持版本；不默认启用版本豁免，所有依赖按项目开源许可/供应链要求。

```mermaid
stateDiagram-v2
 [*] --> Discover
 Discover --> RecoverClosed: capability candidate
 RecoverClosed --> Active: verified owner and current authority
 RecoverClosed --> Limited: optional capability unavailable
 RecoverClosed --> Blocked: required identity or boundary unproven
 Active --> Closing: reload or revoke or disconnect
 Limited --> Closing: reload or revoke
 Closing --> RecoverClosed: fresh incarnation
 Blocked --> Discover: approved remediation
```

Limited 仅开放独立已验证能力，未完成安全恢复的路径仍关闭。优先公开 service/slot/event，若缺接口先区分可选降级与 FR 核心阻塞；再提出最小通用上游 API 候选（可信作用域顺序/实际输入因果证据、授权且有 durable prefix 的观察、最终 handoff/route 证据、合法定位入口），以固定复现和真实版本证明必要性；不默认 fork DSH、不直接修改上游、不预造通用代理。最终原子 handoff 复用 DD-02 DP-02，pre-step/post-execute/observer 或 IPC 查询单独不等原子性，无法证明则敏感路径 blocked，本地获准工作台可独立运行。

### 6. 贯穿案例及验收

合成 REQ-050 及整改任务 T-7：用户从需求工作台显式关联 DSH 会话 S1 到 T-7 并设当前主目标，另一会话 S2 同样可绑定 T-7；S1 另有 T-8 辅助/未来目标。Turn A 启动后捕获 T-7 scope；用户切未来 T-8；迟到工具操作 K1 仍归 A/T-7，下一 Turn B 才读 T-8。用户在原任务详情查看真实 Agent 执行完成及 K1；CI K2 通过但 SHA 不同，K1 验证仍 unknown、企业任务未完成。若 12-18→20 真实改期影响 A，ContextChangeIndex 只标 dirty，在合法下一步骤重取最小范围，不主动唤醒。A 权限撤销时阻断未交付结果及旧活动视图，不停止/重写宿主；S2 独立依实际许可。Workstation UI 跳原生会话及反向定位，打开不执行。fork 不继承有效绑定或旧 occurrence。此为设计样例而非实测。

复用 CTX-06 已有验收；2026-12-09 本轮实际核验 #23 父需求 open，#24–26 closed/not_planned，历史任务分工仅作追溯，不恢复、不重复创建；#10/#13/#14 open，具体实施依原授权；B14–18 导航、CTX-01C 绑定/归因、CTX-02/03 durable prefix/filtered coverage/fork/child/Todo、CTX-04 actual destination/dirty/revoke、CTX-05 exact version/证据及组合 X01–05、FR/P2。重点独立反例：同名跨 workspace session、同时绑定重试、确认后权限收紧、A→B 切换迟到结果、缺 turn start、fork inherited log、crash provisional tail/seq conflict、snapshot-follow race、slow observer、native blocked vs user pending、后台 job admission、K1/K2 mismatch、旧 payload 已准备未交付、导航 A/B 竞态及开历史无执行副作用。H1/H2 实证用获准真实 DSH 两测试会话及 native child，固定独立预期并记录版本、能力、anchor、durability、route/retention、权限、失败/未支持；不得访问未授权历史或企业真实数据。具体 ABI、组件/slot、可靠宿主 capability、收敛 SQL DDL 与性能尚未实证；本轮静态审查与详细设计，无实际代码/CI/宿主测试、未改工程任务或授权。DD-07 Phase II 候选已归档，待用户批准与联合退出；DD-08/04/05/06 由并行专项负责。

#### Phase II 综合证据、风险与退出

固定上游源码为本次实际静态核对证据，非发布版插件实测。A–C 对话中曾报告 7/13/9 断言组，未取得可独立核对的执行记录，不计入本轮实证。D 本次真实执行 Python 3.13.5 / SQLite 3.46.1：固定 5 个合成 capability 判定（全部 verified 才 eligible），内存库 owner incarnation/route/gate 变更条件 INSERT 5 次，仅 initial 与 reverified 两条记录被接受；旧 incarnation、恢复未验证、旧 route 均拒绝。仅简化逻辑与 SQL 条件写入，非 DSH/IPC/真实 handoff、安全测试、生产 schema 或独立验收；临时命令未归档可复现资产。无真实宿主、npm 安装/兼容矩阵、并发、真实企业访问或上游改动。

| 风险 | 分类与责任/退出 |
| --- | --- |
| HB-R01 原生装配/身份/导航 | H1 + EP-04 Probe Required；实际获准 DSH profile 两会话/工作区，包 exports/peer、生命周期、真实 selection、零副作用及权限，失败阻断 FR-10 相应能力 |
| HB-R02 因果归因/最终交付 | H2 + DP-02 Architecture Risk，DD01/02/04/07；真实排队/steering/切换/child、跨进程顺序、route/retention、撤权竞态；旧 scope 错归因或越权交付即失败，无法证明降级 unknown/blocked |
| HB-R03 观察持久性及证据 | DP-01/03 + CTX H01–09/A01–10 Design Gap/Probe Required，DD01/03/06/07；durable prefix/filtered coverage/overflow/restart/fork、job/child late settlement、exact version oracle、rc.2 兼容 |
| HB-R04 运行负载/装配升级 | H1 + DP-04 Probe Required，真实 DSH 同时生成、订阅规模、HMR/unload、owner 资源释放、包兼容、重启失败；不预设未证阈值 |

联合验收直接复用 CTX B01–29/H01–09/C01–10/A01–10/X01–05（MCP 条件项不必建）、FR-08/09/10/11/13、P2/EP，按固定输入与独立 oracle 记录实际 DSH 版本/profile、命令、权限、native anchor、覆盖/耐久、目的地、实际/预期、失败/跳过、脱敏证据。实际接手责任 #23 与已存在共享依赖，未新增任务。TD01/05 静态具备；TD02–04/06–08 Open（接口/owner/capability 实证、独立复验资产、确认/联合交接）；不宣称 Theory Complete/Engineering Ready。现有 T04 Accepted 不变。


