# WorkNerve — 产品体验与工作台融合（DD-09）

[统一软件设计 / J06](README.md#j06) · [项目导航](../../README.md) · [完整讨论与原始图表](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/WORKBENCH.md)

**现行阅读版 · 2026-12-10。** [J06 §5](README.md#j06) 的 F1–F5 已整体批准；下文原审计日期、Proposed/候选标题及图源保留以兼容原引用和追溯。它们不再表示 F1–F5 待批准，也不将原明确待实证、待详细设计或未来范围升格为已实现/已授权。具体决策边界与退出以 [J06](README.md#j06) 为准。

 本卷负责 Atlas 观察内核、授权 ViewClient、几何/时间/手势、开放业务空间和 DSH 原生融合。现行产品原则是核心观察能力及原 P2 逐项等价或更强，不要求冻结像素或指定渲染器。React/DOM/SVG/Motion 与 PixiJS 是有界对照，Canvas2D 为比较；选择受 H5/P2 约束。旧固定视觉参数仅参考。客户端不拥有事实、权限、风险或交付真值；未证 Delta 使用 invalidation + 合法 Snapshot。DD09 收敛原则及 P2 替代判据已纳入 F3/F5 正式基线；具体渲染实现仍需实证。

**直接阅读路径：** DD09 §22：现行体验原则 §0 → 状态与订阅 → Atlas Engine §4 → 开放空间 §5 → 可信交互 §6 → 装配与交付 §7。

**状态规则：** 本卷是相应详细设计唯一正文；现行已确认约束、审阅候选与待实证能力须区分。原领域权威、J06 的批准状态及 FR/P2/EP 优先。文档重整不构成 Theory Complete、Task Ready 或工程授权；原讨论中的基准、评审过程及历史替代方案以固定版本追溯。
<a name="dd-09"></a>

## 22. DD-09 Experience & Workbench Integration 软件详细设计（Proposed，2026-12-09）

**现行约束（DD09 软件基线已批准，联合退出 Open）。** [产品路线](../../PRODUCT-ROADMAP.md#atlas-产品体验基线的替代原则accepted2026-12-09) 是体验替代原则权威，[原 Atlas 设计语言](../../../baseline/DSH-Handoff-4.5.6/01-Frontend-Design-Language.md) 与 [P2](../../../baseline/DSH-Handoff-4.5.6/02-Phase-2-Engineering-Handoff.md) 保留完整业务意图和独立验收，现行 [FR](../../FIRST-RELEASE-GATES.md) 要求逐项等价或更强；不得能力缩减。§0 为现行 R1–6 收敛候选，优先于后文早期固定渲染参数、手势阈值与实现默认。main 已有 presentation/dsh-plugin 结构探针，不是正式 React/Atlas 或真实 DSH 注册。当前需求观察工作台；后续任务工作台、系统专属空间、完整 L2–4、Action UI 仅留结构接缝。

[原审议过程及基准](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/WORKBENCH.md#22-dd-09-experience--workbench-integration-软件详细设计proposed2026-12-09)。

### 0. Phase II DD-09 独立审计接手（2026-12-09；Review-ready / 联合退出 Open）

Phase III 启动基准 `3772de15a5a07a02728c3467e6153f81332f502c`。用户明确确认的产品原则由 [PRODUCT-ROADMAP](../../PRODUCT-ROADMAP.md#atlas-产品体验基线的替代原则accepted2026-12-09) 唯一维护，P2 等价验收候选由 [FR](../../FIRST-RELEASE-GATES.md) 维护。下文旧 DD09.1–5 的固定像素、原型手势阈值、动画周期、DOM 日常 renderer/双 Canvas 过渡、小步等价迁移等仅作为历史实现参考；在该产品决定下不再构成排斥其他等价或更强方案的理由。原件、原图、业务语义、授权、安全、可访问性、必要观察能力及原 P2 ID 保留。旧下文中与现行原则冲突的强制实现解释被替代。下表根据用户提供的 DD09 R1–R6 收敛候选补归档；不是对未检索到的全部前序图表/轮次细节的完整性声明。

| 接缝 | 独立审计收敛候选（Proposed，不自动批准） |
| --- | --- |
| 产品观察内核 | 共享观察内核 + 专业业务空间 + 混合图形能力 + DSH 原生装配。业务关系与观察路径分离，时间精度与业务层级分离，稳定焦点/定位/返回与空间连续性保留；语义缩放不能把真实业务日期或权限改写为显示坐标。 |
| 数据与视觉 | DD04 授权事实/关系及 DD06 资格/观察投影经合法组合进入客户端；重要性、风险、seen/receipt 与视觉表现分离。画面不推断企业业务完成、不维护第二事实或权限权威。保留 DD09.1–5 的基准、取消、恢复与安全边界。 |
| 软件组织 | React 负责应用、装配、表单、可访问 DOM、低频业务视图；独立 TypeScript 承担观察路径、时间坐标、镜头、手势仲裁、布局与局部失效。Atlas 时间轴专有逻辑不进入共享观察逻辑，专业空间不依赖 Atlas 私有 renderer；不提前建设通用图形平台、多 renderer 框架或宿主复制品。 |
| 图形选型 | DOM/SVG/Motion 与 PixiJS 为 Atlas 主 renderer 的平等候选，Canvas 2D 为轻量对照；Three.js/R3F、deck.gl 保留未来专业空间候选，不预装入当前生产骨架。WebGPU、Worker、OffscreenCanvas 按真实瓶颈、兼容与资源证据引入。原型 DOM/双 Canvas 不预设最终选择；各候选仍需免费开源、版本固定、源码及许可证审查。 |
| 工程并行 | Atlas 可在统一共享契约和合成授权 view fixture 基础上与内核并行推进，不能等待全后端；合流以正式 Context/Perception 端口、合法 locator/receipt、基准/撤权和真实宿主验证为条件。不得用模拟 provider 替代最终真实消费验证。 |
| 验收与退出 | 原 P2 逐 ID 等价或增强；真实宿主、Agent 持续输出、长时运行及输入设备、访问安全、可访问性、异常恢复均覆盖。DD09 Review-ready；TD02/03/06/07/08 联合契约、实证分支、等价验收及交接仍 Open，不宣称 Theory Complete。 |

```mermaid
flowchart TD
  C[DD04 Authorized context] --> V[Authorized view composition]
  P[DD06 Committed perception] --> V
  A[DD02 Authorization / fence] --> V
  V --> O[Shared observation state: path / focus / locator]
  O --> AT[Atlas time / camera / gesture / layout]
  O --> SP[Independent professional business spaces]
  AT --> RL[Render Lab: DOM SVG Motion or PixiJS]
  RL --> UI[React application / accessible UI]
  SP --> UI
  HB[DD07 native DSH host bridge] --> UI
  UI --> CMD[Trusted owner commands / receipts]
  CMD --> V
  A -. invalidate and clear .-> O
  A -. invalidate and clear .-> UI
```

图是候选数据/控制关系，不是源码 import DAG，不新增 runtime 服务；Render Lab 是选择阶段，不是生产必经组件。

**Render Lab 候选执行设计（H5 的有界实证，不创建工程任务）**：共同输入为同一获准 synthetic view（含原 P2 fixture、500/498、复杂系统/活动、改期、并行阶段、聚合/人员/文档、乱序和撤权）；同一操作脚本覆盖时间缩放/层级进出/反向、搜索、Inspector、主题/窄屏/键盘、原位提示和动态数据。比较真实帧与交互延迟、P50/P95、长任务、CPU/内存/GPU（可测时）、布局及绘制失效范围、挂载卸载资源释放、实际 DSH 持续 Agent 输出下响应与长时稳定性。记录环境/构建/依赖版本、原始 trace 和人机体验对照；无真实宿主结果只能证明开发候选。对所有候选先以正确性、授权清除、可访问/可操作性及必要体验覆盖为硬门，再比较性能、工程维护和宿主兼容。若 DOM 路径达目标且总成本更低可选 DOM；若 PixiJS 在共同负载下有实质收益且可访问 DOM/文本/焦点/定位接缝可证则选混合图形路径；均失败则诊断瓶颈、回到目标架构比较，而非降级产品。选择依据、阈值及等价 P2 变更经独立证据和必要用户确认后才成为现行方案。无多 renderer 通用层预建要求。

### 1. GOV-003 结构对照与目标结构

比较 Atlas 为中心向外扩展（容易让专业模块依赖时间轴及私有状态）、多个独立前端（查询/导航/状态重复与宿主割裂）、通用低代码页面引擎（牺牲专业交互且配置/组件安全复杂）、共享体验内核+独立业务空间+DSH 原生装配。第四种为首选：不是新增通用 UI 平台，而是在 §13 已确认 presentation/dsh-plugin 物理边界内，纵向组织各 surface/feature，提取实际共享的授权视图、业务 locator、观察状态、设计语言及生命周期；Atlas Engine 保持纯 TS 领域特定软件，不成为所有模块的基类。核心数据/业务推导仍在 worknerve；专业页面独立决定布局但复用授权上下文。没有强制所有界面订阅全部数据、共享一个巨大 store、使用 Atlas layout 或自建宿主路由/会话；按实际需求逐步注册。未来新模块需重新审视结构而非机械追加 feature。

**源码实证（静态）**：既有 §9 固定 D3/MapLibre/XYFlow/TanStack Virtual 源码继续作为手势、坐标、虚拟化参考。此次实读 DSH [client module](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/modules/src/index.ts) blob dce6334ded25201c3f6a7bbcf5f20cff2608ec67，dsh.client dual-face、./client export、artifact revision；[ui-slots](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-slots/src/client/index.ts) blob 74ad0c31dfddf82cd81f52050feccb4bb939c3d5，typed SlotMap / single/list/keyed/chain/hoc / root/session scope；[renderer](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-slots/src/client/renderer.ts) blob caae9de6a964a81d1b485b42987d9891d15d586b，React-free HostObservable getSnapshot/subscribe 与 renderer contract；[conversation definition registry](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-conversation/src/client/conversation/definition-registry.ts) blob c51722ce0be0904bb4a8d1e804c812c2f2134a35、[view registry](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-conversation/src/client/conversation/view-registry.ts) blob 1abf07a5e3d10b82869dd8f2f2d827be1453fad1：owner effect、可撤销注册、重复 target 拒绝；ui-slots package MIT，源码快照 0.2.3-alpha.4 devDependency react ^19.3.1 不等于实际安装宿主 peer 要求。DSH Desktop 的 desktopWorkbenches 仅 §4 固定参考版本实证来源，不假定普通 Web 同样支持。复用现有 native client module/slots/renderer/gateway 与 observable，不重建第二路由/聊天 UI 或强制 iframe；真实入口、框架 singleton、CSS scope、可信身份及 node 数据保留需支持版本测试。未实际安装运行上游或引入依赖。

```mermaid
flowchart TD
 subgraph H[DSH native shell]
  S[Client module / slots / conversation views]
  G[Host gateway / trusted backend]
 end
 subgraph P[presentation]
  F[Surface composition: typed registered components]
  A[Atlas requirement observation space]
  C[Session context cards / locators]
  E[Integration / configuration / knowledge review]
  T[Task or professional spaces - later]
  X[Shared experience: observation / locator / tokens / controls]
  L[Atlas-specific TS camera / gestures / layout / viewport]
  V[Authorized view client: scoped external stores]
  F --> A
  F --> C
  F --> E
  F -.future seam.-> T
  A --> L
  A --> X
  C --> X
  E --> X
  T --> X
  X --> V
  A --> V
  C --> V
  E --> V
 end
 S --> F
 V <-->|typed view / command / receipt| G
 G <--> W[WorkNerve capabilities / authorized use cases]
 W --> CT[DD04 Context / DD06 Perception]
 W --> BI[DD07 Binding]
 W --> IN[DD08 Integration / Evolution]
```

运行职责图，源码 DAG 按 §13：presentation→contracts；dsh-plugin client→presentation/contracts/actual host client; dsh-plugin backend→worknerve facade/contracts/actual host server；presentation 不 import backend、企业 SDK 执行器、SQLite 或 DSH 内部实现。首选 React 组件与 host renderer，纯 TS observation/atlas-engine；DOM/CSS/SVG、external store/useSyncExternalStore + selectors、local hooks；虚拟化与 D3 纯变换按 §9 实证，暂不锁定额外全局状态库。无需另建 npm 包或空目录；复用 §9/13 的候选布局，feature vertical 内聚，实际共享才提取。

```text
packages/presentation/src/
  experience/
    client-view/         # authorized query, subscription, store, commands
    observation/         # navigation, focus, locator, history, safe restore
    ui/                  # Atlas design tokens, accessible shared primitives
  features/
    workbench/           # requirement projection + Atlas presentation
      atlas-engine/      # pure time-scale, camera, gestures, layout, viewport
      components/        # index, timeline, inspector, overlays
    integration/         # local setup, exact review, diagnostics
    perception/          # personal preferences/preview, observation receipt
    binding/             # session target/locator, authorized context view
  composition/           # approved surface contributions (not host API)
packages/dsh-plugin/src/client/
  entry.ts               # native registration + owner disposer
  gateway-transport.ts   # actual host adapter, no authority
  surfaces/              # actual supported slots/routes/session view adapters
```

文件名可逆示例；首次只实现获准工作台与必要接入/配置/交互接缝；后续按范围增模块。不在每个 feature 复制 client store、设计 tokens、业务计算或后台 subscription。

### 2. 前端状态、数据订阅与可信交互的实际结构

明确四类状态：①后台权威事实/业务规则/当前资格（DD01–08，禁止前端自算完成、风险、授权、偏好有效性）；②客户端当前获准视图的只读副本（每查询/主体/目的地/范围与 basis 的有界 store，非全局业务 DB）；③本地观察参数（scope、时间镜头、筛选、选择、返回栈、Inspector 展开/滚动、安全恢复参数）；④组件临时状态（hover、gesture、frame、animation、form draft、measurement）。只有明确查看 receipt、用户确认规则、绑定或安装等动作经可信命令改变对应 owner；观察状态与事实隔离。共享设计语言不要求共享所有状态。禁止 localStorage/会话历史持久化未获准业务 payload、证据/身份/秘密；稳定 ref 自身也需保留授权，重开重新解析。

NextGen 的 DSH 客户端在每个挂载面板中维护一份授权视图。与既有 Delta 消费者共用 presentation 的 `createViewStore` 做快照替换和订阅，工作区客户端单独验证 HTTP 基准、SSE 版本和查询范围。首次收到一致的实时快照才展示，失效后等待完整替换，撤权或连接失败即清空。镜头和阅读栈仍归交互层。共享文档按入口需求定位，汇总和已读按同一版本去重。文档引用允许反查，主动推荐仍要求任务明确列出交付物。

**实际只读视图入口**（复用 DD04/06 及 C08 的已有私有授权 DTO/Result，以下为客户端适配示意非新协议/ABI）：

```ts
interface ViewStore<T> {
  getSnapshot(): Readonly<ClientViewState<T>>;
  subscribe(listener: () => void): () => void;
}
interface ViewClient {
  open<T>(request: ViewRequest<T>, signal: AbortSignal): Promise<Result<ViewHandle<T>>>;
  // actual transport is injected; caller and scope are resolved on trusted server
}
interface ViewHandle<T> {
  store: ViewStore<T>;
  dispose(): void;
}
type ClientViewState<T> =
  | {kind:"loading"}
  | {kind:"ready"; view:T; basis:ViewBasis; quality:ViewQuality}
  | {kind:"stale"; view:T; basis:ViewBasis; quality:ViewQuality}
  | {kind:"unavailable"; reason:SafeReason};
```

ViewRequest/ViewBasis/ViewQuality 是 DD04/06 现行已授权 view 的客户端映射；不另造 Canonical Schema。open 采用 snapshot+subscription 无 lost wake 的 DD04 合法契约；若实际宿主不能证明可靠 push，使用失效通知+重取一致授权 Snapshot，或获准有界轮询；不假装支持完整 delta。查询 key 至少包含实际授权会话/主体代次、workspace/scope、查询 fingerprint、purpose/destination、兼容/语义版本；基准 epoch/revision 等由可信服务提供，缓存命中不能放宽权限。相同授权条件的活跃消费者可引用计数复用同一 view subscription；跨 session/purpose/model/user 不默认合并。以 useSyncExternalStore 的稳定 snapshot reference + selector 或分区子 store，只有受影响的已授权 row/inspector/awareness slice 通知；跨行关联或同事务结构更新须原子发布同一 view，不逐条露出中间状态；客户端不得依据全局 journal 自行推导正式业务或聚合资格。subscribe 仅表示渲染监听，不等同 PER seen receipt。初次 baseline/重连无历史动效；仅可信 occurrence/eligibility 触发实时原位变化，客户端视觉聚合不改变事实和事件 ID。

```mermaid
sequenceDiagram
 participant U as Surface / view store
 participant G as Host adapter
 participant C as Context / Perception
 participant R as Reactive / committed view
 U->>G: Open typed scope view
 G->>C: Resolve caller / destination / scope
 C->>R: Register dependency + consistent baseline
 R-->>C: Authorized view at basis B
 C-->>U: Snapshot B + subscription
 R-->>C: Committed changed authorized view
 C-->>U: Delta B to B1 or invalidation
 U->>U: Validate basis, atomic store publish, affected selectors
 alt gap / late generation / overflow
 U->>U: Stop stale live updates
 U->>G: Fresh authorized baseline
 else known revoke / invalid permission
 C-->>U: Invalidate authorized view
 U->>U: Clear affected view, index, selection, in-flight render
 end
```

客户端每次 open 使用独立 local request generation 与 AbortController；旧查询、旧 scope、旧连接返回即使 revision 更高也不能替换当前视图；可信 epoch/guard/fence 与前端 token 分开，token 不是授权。validate schema/key/basis；乱序、缺口、重复冲突时保守 invalidate/resnapshot，duplicate exact 不重新播放动效。断线不得将数据缺失当删除；仅在仍有可证当前许可及允许时效策略时显示明确 stale，否则清空/unknown；已知撤权立即清除所有受控派生视图/索引/浮层/定位、取消交付，不能承诺召回已送达浏览器或外部历史。订阅回收、重连、跨界面重复消费遵 DD04/07，卸载释放监听/rAF/timer/worker/请求及本地临时状态，不停止独立后台 runtime。不能以连接丢失作为继续授权缓存的依据。前端安全不能替代后台发送前的可信 guard。

**真实业务调用例（FR 合成 R-101）：** 需求改期 12-18→12-20 经 C08 commit→DD03 受影响依赖→DD06 计算当前下一节点、事件资格、角色相关性→DD04 可信授权 view revision 更新→client-view 原子替换受影响 row/locator/event slice→Atlas 保持选中/镜头、在真实改期发生时间呈现信号、详情另定位新计划日期。500 行情况下不因事件重建所有 DOM；同一 event 在根/阶段/会话呈现仍一个 occurrence；用户明确查看经 PER command 返回 receipt 后更新 seen 而非直接消除风险。无授权或知识 guard 时不显示错误旧状态；正常状态提交、视图改变与动画帧独立。任何任务或部署完成不从 UI 推导企业需求完成。冻结 Atlas 4.5.6 的固定索引、独立时间缩放/跨层手势、抽屉、原位信号、人员/文档/聚合与 P2 不变；默认关闭/动画被系统 reduced motion 或明确设置禁用时按原允许行为，不因测试默认值错误丢失正常动效。

#### 2.1 在同一条需求上核对两次改期

用户从日历点开一条旧改期，首先要确认当时发生了什么、现在按哪天交付、下一步安排是否也变了。沿用 [Atlas 设计语言](../../../baseline/DSH-Handoff-4.5.6/01-Frontend-Design-Language.md) 与 [P2](../../../baseline/DSH-Handoff-4.5.6/02-Phase-2-Engineering-Handoff.md) 的 T-04、N-06、A-06。以下是[公开合成回放](https://lordvenatagon.github.io/dsh-worknerve/#schedule)的操作样例和异常复验，限 R-101。

| 要核对的事实 | 第一次改期详情应呈现的内容 | 用户操作 |
| --- | --- | --- |
| 改期发生时间 | 12 月 15 日 10:30，联调窗口后移。当天 14:45 又有一次调整 | 从同日聚合标记展开两条记录，选 18→20 日。用“定位发生时间”回到 15 日 |
| 当时决定 | 从 18 日改到 20 日，依据版本 7。此后又改期一次 | “定位新计划”落在 20 日，标明当时计划，同时保留当前交付日 |
| 当前交付 | 第二次因增加回退演练，从 20 日改到 22 日，依据版本 8 | 查看另一条记录或返回需求，当前承诺始终为 22 日 |
| 下一节点 | 当前阶段 Implementation，下一节点 Verification 仍在 20 日 | 可进入验证阶段。不能从交付变化推导阶段同步后移，也不能因日期相同把验证节点当作第一次改期 |

**位置与选择。** [详情抽屉](../../../packages/dsh-plugin/src/client/workspace/schedule.ts)保留所选记录、与当前计划的关系及依据入口。原位聚合可以倒序列出，不能靠行号判断发生顺序。[时间轴定位](../../../packages/dsh-plugin/src/client/workspace/signals.ts)默认使用发生时刻，只有主动定位计划才采用该条记录的目标日。日期没有具体时刻时不得伪造午夜事件。通过“返回上个位置”恢复原记录和观察位置；关闭详情后按 N-06 恢复焦点。聚合、动画、跳转和返回本身都不证明用户已读完全部记录。

**更新期间如何保留选择。** [场景恢复](../../../packages/dsh-plugin/src/client/workspace/scene.ts)按[既有改期标识](../../../packages/contracts/src/nextgen.ts)重新核对。数组位置只用于当前投影。相同记录换位置可以跟随；原依据被替换、记录撤回或目标已不可见时，旧选择不能落在复用相同位置的另一条记录上。原先无依据编号的记录仅在有发生时间且前后可唯一对应时允许补齐。失去授权时按 §6 清理受限内容，不能通过返回栈恢复。

**对照纠偏。** 公开回放中两次改期都有效。另用 [Cedar 演练](../../../packages/dsh-plugin/README.md#schedule-review)验证相同日期下的相反情况，按 [DD-08 §5](INTEGRATION-EVOLUTION.md#dd-08) 取得结论。待核时允许比对已知记录，停止将争议日期描述成确定承诺。隔离时关闭相关读取。纠偏后回到 18 日，旧详情和未读不得重新出现。再收到真实改期时仅出现 18→22 日。旧定位器不能指向这条新记录。

**复验与失败判据。** 在“两次改期”依次接收两次变化，打开聚合中的第一条、定位其计划并返回。若跳到 22 日、返回后选中第二条、将两次变化合为一条或把下一节点移到 22 日，均失败。再用“核对会话”检查 `TRIAL-101-7` 和 `TRIAL-101-8`，再次读取应说明范围内无新增，返回地图后仍见 R-101 交付 22 日。[现有 Pages 测试](../../../tests/pages/verify.mjs)覆盖会话回放操作，历史定位及返回需另行核对。窄屏、减弱动效、滚动与焦点恢复仍按 P2 独立验收。公开回放不证明安装版授权、跨会话已读或撤权清理。

**文案候选。** 历史记录的“定位新计划”容易被理解为今天的最新承诺。可在历史项上写“定位当时计划 · 12/20”，仅在确认是当前计划时写“定位当前计划 · 12/22”。保留原有两个定位入口。先在隐藏回放提示的情况下请试用者预测落点，记录误选和返回后能否继续核对；现阶段没有用户误选率证据，不据此改变已批准交互。

### 3. 本轮验收设计与下轮边界

沿现有 FR-01/08/09/10/13、P2 D/T/N/A/I/P/Q、PER-006/CTX、C08，无新 release gate。独立测试：①相同事务跨行更新不暴露半状态；②A scope 请求延迟、用户已切 B，A 返回不覆盖；③同一 event 两 surface 共享稳定业务身份，打开不自动 seen，明确查看 receipt 后同一合法观察状态更新；④撤权/guard/断连/慢消费、旧 epoch 与增量 gap、重取 baseline，未验证 stale 禁止；⑤500 行、深层、稳定镜头/选择与仅受影响渲染，真实动效/手势、内存、长任务和卸载回归遵 P2；⑥专业 module 不 import Atlas 私有代码即可消费 Context/Perception，卸载不影响独立后台/其他模块；⑦无 native slot/可信 UI-only 路径时允许获准独立开发 harness 或安全 locator/本地专业入口降级，不把开发 harness 当宿主验收。纯函数/状态测试可用现有 Node test；组件/真实浏览器依实际宿主选 Vitest/Playwright 等开源可审计候选，保留原独立 oracle，未新增依赖。未执行代码、真实 DSH/Windows、UI 渲染或 Mermaid、独立 Agent；具体 slot 注册/API、可信确认、传输及实际 React peer 仍需支持版本实证，不能把本文接口当可运行 ABI。

后续 DD-09 在同一章节继续深化：Atlas 具体布局与手势执行/动画生命周期、真实组件组织与数据投影；跨业务空间 locator 和会话原生交互；企业接入/语义核实/个人策略的预览确认、诊断与恢复的实际入口；最后原 P2/FR 与 DD01–09 联合工程交接。当前只是 DD-09 首轮候选，未改 T05/T06 正式状态或工程任务，不重开已结束专项。


### 4. DD-09.2 Atlas Engine：统一场景、坐标、手势与局部渲染（Proposed，2026-12-09）

基准 3d7f662010924105c98785b2b4a77af349c53f35；依 GOV-002/003、§9、DD-09 §1–3、PER-006、DD04/06，重新实读冻结 [Atlas 4.5.6 HTML](../../../baseline/DSH-Handoff-4.5.6/baseline/DSH-Workbench-Scope-Atlas-4.5.6.html) blob ffc96857b864ffd35d3877d3e2e3f3659e182537，重点 L519–529、L616–686、L699–770、L874/929–935、L1026–1049、L1069–1104、L1110–1136 与 CSS L363–405；设计语言 §4–7 及 P2 原矩阵。§9 的 D3/MapLibre/XYFlow/TanStack Virtual 固定源码参考不重复引入依赖。当前是静态源码和软件设计，未运行原型、宿主或生产代码。

#### 4.1 目标结构与渲染分工

GOV-003 比较纯组件驱动（布局/高频交互及副作用耦合）、全 Canvas/WebGL（大量命中、文本、焦点、表单、辅助技术和专业浮层需自建）、通用地图/Gantt 引擎（地理或任务管理语义不匹配冻结递归观察空间）、纯 TS 观察引擎+混合 renderer。选最后者，依据业务连续性、交互可访问性与独立验证，而非最小 diff。原型日常以 DOM/CSS 呈现，L645–678 已采用两个临时 Canvas 表达镜头过渡；§9 的 DOM/CSS/SVG 优先需明确为**日常交互 renderer**，不应去掉镜头 Canvas。正式设计改为同一授权 Scene/RenderPlan 供 DOM/CSS/SVG 与 Canvas 过渡 renderer 消费；避免从 DOM 抓取业务数据/全量截图作为真值、两套几何及布局。不是引入通用图形引擎或命令式重写全部 UI。Canvas 仅装饰且 aria-hidden/inert、pointer-events:none，过渡结束恢复正常可操作 DOM；失效立即清除。后续只有实测日常绘制瓶颈才考虑静态网格等进一步混合，不提前 WebGL/OffscreenCanvas。

```mermaid
flowchart TD
 V[Authorized View / current basis] --> P[Requirement projection]
 O[Observation state / scope / focus] --> P
 P --> T[TimeScale / row geometry / layout]
 I[DOM input / measured hit context] --> G[Pure gesture arbiter]
 G --> K[Camera / observation intent]
 K --> T
 T --> S[Immutable scene / render plan]
 S --> W[Virtual viewport / hit refs]
 W --> D[Interactive DOM CSS SVG renderer]
 S --> C[Temporary dual scene Canvas renderer]
 A[Trusted attention / receipt] --> S
 F[Frame scheduler / lifecycle] --> D
 F --> C
 D -->|explicit inspect / locate / seen command| O
 O -->|authorized query or command| V
```

源码模块沿 §22 §1 feature/workbench/atlas-engine，内部 time-scale（坐标、bounds、tick hysteresis）、camera（纯 transform/transition）、gestures（归一/仲裁）、layout（row、track、collision、aggregation）、viewport（window/anchor）、scene（不可变绘制语义、视觉 key）；browser adapters（DOM measurement、ResizeObserver、input/rAF、Canvas painter）与 React components 负责副作用；共享 experience/observation 管稳定 scope、selection/history/locator，不依赖 Atlas Engine。纯核心无 DOM/React/DSH/网络/时间全局依赖；注入 Clock/measure metrics，测试可固定。不是每个子目录都必须独立 package。

#### 4.2 坐标系统与场景契约

三个坐标独立：业务时间（来自授权 TimeFact 与 calendar/timezone/精度）、连续显示时间坐标 u（纯单调显示域）、物理视口像素（CSS px，设备像素仅 Canvas backing store 使用）。日期只按已确认业务日历表达；date-only 用显示日单元中心，原型 .5 日偏移是视觉约定，不是实际中午发生；瞬时/小时精度按已证时区转换，未知/无日期不强制映射为 0/今天；DST 等真实时区边界保持可证含义，刻度允许实际一天非固定 24h；超出已知可表达范围使用限制/无日期详情。不可逆混合精度不宣称恢复原始业务时间；fromWorld 返回 display coordinate 用于指针锚、刻度与浏览，绝不反写业务日期。

```ts
interface AtlasTransform {
  origin: DisplayTime; pxPerUnit: number;
  scrollX: number; scrollY: number;
  plotWidth: number; bodyHeight: number;
}
interface VisualMark {
  key: VisualKey; rowRef: StableRowRef; targetRef: AuthorizedTargetRef;
  anchor: DisplayTime; intervalEnd?: DisplayTime;
  kind: VisualKind; label: string; tone: VisualTone;
  observationRefs: readonly ObservationRef[];
  // Actual attention/semantic fields from authorized projection, not derived from color.
}
interface ScenePlan {
  basis: ViewBasis; scopeRef: ScopeRef; geometryRevision: string;
  rows: readonly RowLayout[]; marks: readonly MarkLayout[];
  groups: readonly VisualGroup[]; visibleWindow: VirtualRange;
}
```
私有 UI 类型候选，非 rc.2 结构；ViewBasis/AuthorizedTargetRef/ObservationRef 复用已有可信投影，只取必要字段。VisualKey 按 scope/row/representation/target/occurrence 稳定编码；同一业务对象在两空间可不同 visual key 但保留相同业务引用。VisualGroup 记录全量获准 member visual refs、各真实 anchor、代表 label/tone、额外数量与 label rect；group key 不是真实事件，不用数组 index 代替成员身份。ScenePlan 可按行/区段结构共享，只存当前合法范围，不要求每次 materialize 全量，Canvas 只接受过渡所需受限场景。

统一变换：画布局部 x=(u-origin)*s-scrollX，逆 u=origin+(scrollX+x)/s；x 已扣固定左索引和 viewport 左缘。指针缩放先算 u，再计算新 scrollX=(u-originNew)*sNew-x，最后按真实时间域/plotWidth 钳制。只在钳制不可避免时失去锚点。例：origin=0，s=60px/day，scrollX=300，指针 x=120，则 u=7；放大至90，新 scrollX=510，7*90-510=120。真实业务 date-only 由转换层先加显示半日偏移，不能重复加。纵轴 y=prefixHeight(row)-scrollY，固定 header 单独处理；左右索引共用同一 scrollY 和 row plan，禁止两套虚拟列表自己估算。保留默认 today 约54%、初始尺度公式、根行120/96、左316、详情410等基线（实际视口和设置适用）；范围按真实已知时间，缺数据使用明确空态而非虚假日期。日期标尺日/周/月/小时及滞回沿原设计语言和原型，原型 minScale=plotRoom/span，maxScale=max(minScale, root124/deep960) 是基线证据而非跨环境新业务约束；不能用图表默认 fit 全量覆盖。Inspector 打开只变化 plotWidth/必要最小平移，尺度不变；窄屏覆盖式。

#### 4.3 手势仲裁与镜头事务

<a id="map-interaction-boundaries"></a>
**统一工作现场（2026-12-23）。** 按[维护者确认的范围](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7981940018)，从地图、搜索、我的工作、动态或宿主抵达同一对象，基于同一授权视图解析、读取与执行。保留真实来路，允许中断和恢复。查询不产生已读回执，撤权后旧实例失效。先完成现有工作台与输入和界面的解耦，再接入具体职责视图。决定、替代关系与复现路径见 [ADR 0003](../../adr/0003-workspace-operations.md)。

**分层内核、多现场会话与开放声明式图层引擎（2026-12-23）。** 在 ADR 0003 基础上，维护者确认将 NextGen 客户端进一步拆分为零循环依赖的五层纯 TS 架构（`targetResolve`/`scene` → `camera*` → `observation`/`workspaceSessions` → 薄 `surface` 壳层），以单查看者多现场会话管理器提供原子同步撤权与零自由文本 `v1` 持久化，并将全局图层升级为 7 个内置一等层与 `adapter/*` 共享的声明式聚合/避让管线（保留 `NextGenMapLayer` 契约、旧 ID 别名、`auto` 默认预设、Wave 3 `RowGeometrySlice` 接缝及原 R-101 / Atlas 4.5.6 回退）。完整方案比较、边界与核验记录见 [ADR 0004](../../adr/0004-layered-workbench-architecture.md)。

**NextGen 交互职责（2026-12-22，L1 兼容修订）。** [维护者再试用决定](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7941688381)取代 [12 月 21 日任意深度向下滚直接回总览的约定](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7912809988)。总览缩放独立于选择。详情按住 `Ctrl` 向下滚一次恢复实际来路的上一层，直接跳到阶段也按真实来路返回。「返回总览」恢复总览，`Esc` 可恢复进入前的清单、位置和焦点。日期栏独立调时间。下文原型阈值与手势规则供历史对照，沿用冻结的 Atlas 原件和原 P2 验收。

| 职责 | 持有的状态与允许的变化 | 需要防住的回退 |
| --- | --- | --- |
| 时间与业务事实 | 保留授权对象身份、起止依据、日期精度。阶段计划、实际执行、任务覆盖、里程碑和交付日分别读取。区分今天线的时钟和来源观察时间 | 将任务计划当成阶段实际结束，按相邻节点补工期，跨午夜改写来源、会话依据或已读状态 |
| 视野与坐标 | 管理时间中心、横向比例、纵向密度、滚动位置与有效边界。两轴分别限幅，保留反向恢复所需的起始视野与缩放量，丢弃超出完整范围的输入。绘制、命中、指针锚定和返回共用同一套正逆变换 | 调密度连带缩短观察周，或放大到一半自动进入最近需求 |
| 业务导航 | 按明确对象身份进入、切换和返回。保存来路、视野与焦点，恢复前重新核对可见性 | 预览或取消就压入历史，重排后按旧行号误开对象，撤权后恢复旧内容 |
| 输入与动效 | 阶段滑动和双指捏拢分别处理边界、预览、提交与取消。详情中的一次向外联动滚轮手势退出一层，吸收同向惯性。`−` 和双指捏拢先缩至当前对象初始视野，随后才退出一层。不对镜头额外拉远再拉近。动画结束不得抢走用户新选的控件焦点 | 惯性跨层或缩动总览，反向后仍提交，关闭动效后无法切换 |
| 布局与呈现 | 总览、需求和阶段共用日历坐标与同一个区间投影，长条可直接进入。重叠工作分轨，任务间空白按对应阶段时间范围命中。短时段只扩大命中区域。保留聚合项到原对象的路径 | 进入后只剩节点，扩大命中区改写时长，重叠时替用户选择，缩小后丢失异常入口 |

<a id="map-layer-composition"></a>
**图层协调（2026-12-22，L1 兼容补充）。** [维护者再试用决定](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7935733402)沿用等比例的共享日历。阶段等高，已完成填实并在空间允许时标勾，后续只留轮廓。起止区间、只有开始的起点和独立日期分别投影，缩远时收拢辅助符号并约束无有效工作的外侧空白。用一套规则管理[内置层与 Adapter 声明](../../../packages/dsh-plugin/README.md#在同一张地图上叠加信息)，避免每层重复决定坐标、碰撞顺序或点击行为。

- 首屏从明确分配给可信查看者的任务选择当前重点。需求筛选确定可见行并重排，图层开关只控制叠加对象。阶段时间线、时间坐标与授权规则各自独立。
- `NextGenMapLayer` 仅在可信客户端组装时传入名称和对象引用。任务、交付物、改期与记录是内置分组。`layerModel.ts` 每次按当前授权投影和可见需求解析，保留共同交付物的需求来路。同一需求、类型、对象只展示一次。未知引用跳过。没有可靠日期的对象保留在清单中。
- `timeline.ts` 和 `phaseRibbon.ts` 先保留需求归属、真实区间和选择目标。`layerView.ts` 按投影后的可用宽度聚合，`routes.ts` 统一避让。优先保留异常。标签可缩短，时间锚点不移。窄屏或空间不足时从行内数量打开。
- `layerIntent.ts` 响应真实停留或键盘聚焦。预览沿用已选层，不打开对象、不改变历史或已读。显式打开沿既有路径，更新时重新解析，撤权时清空。此决定只涉及显示组合，不更改 Adapter 协议、rc.2、授权或原有宿主回退。

设计对照包括按明确分配建立本人视图、限制平移与缩放范围，以及把图层可见性作为显示属性。[Linear My Issues](https://linear.app/docs/my-issues) · [D3 zoom constrain](https://d3js.org/d3-zoom#zoom_constrain) · [MapLibre Layers](https://maplibre.org/maplibre-style-spec/layers/)

**在[现有工作台](../../../packages/dsh-plugin/src/client/workspace/)内渐进拆分。** `viewport.ts` 管理比例和可移动范围，`zoomPath.ts` 计算可逆比例及一次滚动的意图，`camera.ts` 保存来路、对象跳转和总览恢复，`mapInput.ts` 处理手势。`geometry.ts` 负责坐标换算，`stageSwipe.ts` 的边缘长滑只产出预览或切换意图，`scene.ts` 校验可恢复位置。`phaseTime.ts` 分别投影来源区间和任务覆盖，`phaseRibbon.ts` 统一按比例绘制、分轨和命中。工作台读模型的可选 `plannedWindow` 和 `actualWindow` 只接受明确开始，结束可缺。日历日期含结束日，带时区时刻使用左闭右开区间，端点精度一致。日期字段仍为独立日期。SQLite 第 12 次迁移增加可空端点，历史记录保持原样。旧来源可以只有任务覆盖或里程碑。此补充不改变 rc.2、身份、授权、批准和交付判定。

**本地显示与来源分离（2026-12-21 补充）。** 按[产品决定](../../PRODUCT-ROADMAP.md#shared-time-map)，语言资源只用于工作台提供的界面文案、状态名称、无障碍文字和日期标尺。Adapter 负责来源内容和语种，界面不翻译来源字段，不将本地化字符串写回正式记录。颜色模式监听设备变化，用户主动切换沿用现有宿主入口。动效独立于配色。检查同名的菜单与需求标题，切换语言时只允许菜单随之改变。`languagePicker.ts` 使用工作台主题，支持键盘选择、取消及恢复焦点，手机直接列出选项。标尺只显示「班」「休」，日历来源在日期详情中区分。

**用同一条需求检查边界。** 以一周为窗，改变密度后仍能对齐同一日期。拉远时短评审仍可找到，拉近后停在任意比例。点测试区间看到各轮，点第三轮看到该次失败。普通平移、未完成的长滑、成功切换及反向打断分别核对当前阶段和返回位置。再回到最初一周，核对日期、密度、焦点及来源身份。没有相邻阶段、仅有计划日期和撤权分别按真实状态处理。

**Atlas 4.5.6 历史手势基线**

```ts
type GestureMode = "idle"|"native"|"pan"|"timeZoom"|"armedEnter"|"armedBack"|"camera"|"consumed";
interface InputSample {
  sequenceRef: string; timestamp: number;
  dx: number; dy: number; ctrl: boolean; shift: boolean;
  hit: HitContext; scopeGeneration: string;
}
interface GestureResult {
  state: GestureState;
  preventDefault: boolean;
  intent?: NavigationIntent;
}
```
DOM adapter 归一 deltaMode（原型 line=16、page=max(120,viewport*.8)），保留真实 modifier/方向/输入时钟和命中区域，不以 delta 猜硬件类型；ctrl+wheel 是 pinch 候选，需实际 Windows 触控板验证。按原 wheelRoute/规范：普通画布纵/横滚动 native/pan，标尺 timeZoom，Shift 横向，局部可进入入口向上累计，深层观察周期/面包屑向下累计返回；普通节点/人物/文档/浮层控件不触发进入或普通返回；深层明确 pinch 可返回，入口 pinch 可进入；实际 native scroll 不 preventDefault。锁定连续输入来源、方向、目标与当前 scope generation；意图改变/目标离开/失效/卸载取消；明确排除普通滚动到底。局部入口容错12px/7px、标签最大152px，wheel idle225/release125、enter68、back44/pinch32、pinch gain3.5、至少两次输入，镜头逆向34（原型累积截断，不能解释成物理距离）；保持原始行为与原测试，不调参求过测。惯性尾部 consumed，reverse 仅符合冻结的反向 pinch，普通滚轮不反转镜头或多层跳转。输入合并仅针对可累积位移，不能丢方向/命中/双输入计数或取消事件。

```mermaid
stateDiagram-v2
 [*] --> Idle
 Idle --> Native: ordinary scroll / blocked UI
 Idle --> TimeZoom: ruler or legal zoom
 Idle --> Armed: eligible entry or return band
 Armed --> Consumed: target changed / invalid
 Armed --> Preparing: two inputs and threshold
 Preparing --> Camera: authorized target scene ready
 Preparing --> Idle: refused / cancelled / superseded
 Camera --> Camera: admitted reverse pinch
 Camera --> Settled: forward progress reaches 1
 Camera --> Restored: reverse progress reaches 0
 Camera --> Idle: revoke / guard / dispose
 Settled --> Consumed
 Restored --> Consumed
 Consumed --> Idle: gesture released
 Native --> Idle: released
 TimeZoom --> Idle: released
```

镜头是 UI transition，不是正式业务事务；但必须保证观察路径、栈、选中及 Scene 切换的一致性。原型 L665–678 capture old→commit target→capture new→双 Canvas→若反向 rollback 原 view/history/cache；正式实现可保留可逆暂态，但建议 prepare 两份合法 scene 与目标观察参数，token 绑定 scope generation、当前可读授权 basis、from/to、theme/geometry version；完成后一次提交观察路径/返回栈，反向到0恢复合法 from，不把中途 target 持久化为正式导航。若宿主必须先 mount target 测量，则 staged DOM inert/不对外发布、不提交历史，取消必须回收。缺授权或关键数据不开始镜头；等待时保留合法当前界面、取消可用。共享同一真实时间 anchor a，两个场景在 progress p 使用同一 transform：s(p)=s0*(s1/s0)^ease(p)，xAnchor(p)=x0+(x1-x0)*ease(p)，所有 markX=xAnchor+(u-a)*s；按原300ms、双场景揭示与垂直聚焦（原型 t=.18 后 reveal、.50 toolbar cut）复现，easing/视觉曲线以冻结源码/真实对照为准。改变 playDirection 连续逆行，不重启或跳帧位置；减少动效直接安全提交最终状态。Canvas 绘制受 viewport 限制，DPR cap2 为原型参考，不常驻两块全业务画布。正常数据变化不冻结后台：镜头中的视觉场景可短暂固定，仅在仍授权/guard 有效时；有新合法 basis 时最终 commit 前重新解析目标与布局，受影响选择/行失效安全降级；已知撤权/已核实知识错误立即撤下两场景及 DOM 派生内容，不能等待300ms动画结束。尺寸/主题变更优先中断或以新一致 geometry 重建，不能旧 Canvas 覆盖新宿主。保存/反转时重验当前合法路径，不能恢复旧事实快照。只持久化已 settle 的安全观察参数。

#### 4.4 事件布局、聚合与虚拟窗口

业务投影传入真实日期锚、阶段/计划/实际/事件类别、重要性、seen/attention、稳定引用、合法 locator；布局不从时间或颜色重新推导风险、阶段完成、资格或相关性。Track 分为主正式阶段/状态与次级事实轨迹，行高保持基线；并行、整改、回滚用已获准独立阶段实例，不强行六阶段。Label placement 与 anchor 分开：测量当前字体/主题/density 的标签宽度，得到受限 rect，按已批准重要性/未查看/时间及稳定 key 组织碰撞组；参考原型 inlineLayout 相邻重叠合并后重新计算代表 label/宽度、检查上一个组，避免单次扫描遗漏传递碰撞；组中心/标签位置仅视觉坐标，每个真实 anchor 保留。+N=额外成员数（总数-1），不是未读/风险数。主线节点、计划与实际、文档版本和活动用各自冻结呈现，不把所有 mark 合并成单一规则；视觉聚合的具体代表选择以原型/P2 为准，数据不完整时不得宣称全量计数。单独排序/索引完整合法集合，用于搜索、计数、聚合成员、视野外提示和定位；窗口不能成为唯一数据来源。展开聚合按真实成员引用请求或读取合法完整列表，支持分页/搜索、焦点恢复；当前 viewport/theme 不同可以重新聚合，不能修改 occurrence ID 或生成事件。

纵向固定行高可用 O(1) prefix window：first=max(0,floor(scrollY/h)-overscanBefore)，last=min(n,ceil((scrollY+bodyHeight)/h)+overscanAfter)（end exclusive）；实际 bodyHeight 不含固定表头。原型根层 n<=30 全挂载、前8后10 overscan、近边缘再换窗，是可比较基线而非强制沿用未验证阈值；深层统一窗口机制，若实际变高需求则用有界测量/前缀和并锚定。用一个虚拟行窗口驱动索引和主画布；目标行未 mount，先按授权稳定 rowRef 解析 index→滚动定位→挂载→焦点/详情；筛选/插入/改期时以 rowRef+offset/timeAnchor 还原，原锚失效选择合法相邻行或祖先，不能泄漏旧目标。横向按 interval intersection 而非仅 start point 裁剪，纳入跨入窗口的活动/轨迹、标签宽度 overscan 与碰撞闭包；如果不能证明局部 layout 等价则先全行计算再裁剪，不为了性能漏事件。完整集合的统计不从 DOM 计算。500 项/498未归档 P-01、3个8系统/32活动 P-02 以冻结 fixture 独立验证；不把估算挂载行数当实际帧率。

#### 4.5 帧调度、动效、错误出口及测试

三个时钟/失效通道：业务 view revision 更新（原子替换受影响投影/row plan）；交互 frame（镜头/滚动/尺寸的最新合法 geometry）；注意力 eligibility 与动画（PER 已授权规则+视觉策略）。真实业务提交不能被 rAF 当持久事件队列丢弃；同帧可合并几何与最新当前状态，但保留已证独立 occurrence/receipt，重复 Delta 不重播。FrameScheduler 按 view/scope/geometry/metrics 版本标记 dirty，read measure→pure compute→write/publish，同一帧只调度必要工作，避免循环 DOM measure；React external store 更新语义状态/窗口，帧内镜头 transform 与 Canvas paint 不驱动每帧全树 setState。scale 变化需要相关行重布局，单行状态变化只失效该行及确有依赖的跨行/总览；尺寸/字体/主题改变再失效测量 cache；有界 memo，未测不得声称 O(1) 全业务更新。

动效 owner 使用当前合法 PER observation/event identity、unread、deadline eligibility，不从 DOM class 判业务。原型 L1115–1136 明确 visible representations 全部适用、无任意8目标 cap、deadline 与 unread completion 独立；保留冻结 3.6s 有峰值/静息的呼吸及静态风险色，具体节点动画，纯 +N 计数绝不呼吸。普通新变化一次，已查看完成停止其未读动画但独立风险继续；视野外提供正确方向/计数及定位，不在所有离屏 DOM 上动画；首次 baseline/重连/历史查询不伪造 arrival。默认在无用户关闭/系统 reduced motion/页面 hidden 等条件时允许必要动效；禁止测试 harness 默认 reducedMotion=reduce 或 attention off 后宣称真实动效通过。诊断至少区分 eligible（获准应提示）/visible representations/animated targets、reducedMotion/attention setting/hidden、拒绝与未挂载原因；不记录私有业务 payload。显式关闭/后台停止动画而不丢文字、颜色、风险、未读及静态计数；恢复重评当前状态，不重播已查看事实。已知撤权/guard 优先阻断，不等动画/虚拟窗口更新。卸载取消 rAF、ResizeObserver、事件监听、定时器、Canvas、请求、缓存及订阅，原生宿主重新挂载不重复 handler。

独立验收沿 P2 不新建门槛：T01–04 固定日期/坐标/锚/碰撞（比较全布局与窗口结果）；N01–06 固定归一输入序列、双确认、惯性、反向、普通滚动到底、Inspector 窄屏与目标失效；A01–06 使用冻结 fixture 和真实帧录制验证 3.6s/峰静/颜色/风险独立、跨层 identity、+N、后台/reduced/off、重新进入；I01–04 事件发生日与新计划日、历史/未挂载定位及完整人员文档详情；P01–04 记录真实 DOM 数/布局计算范围、帧率、长任务、内存、连续滚动缩放与 Delta 竞态；Q01–05 保留原主题/焦点/重开/恶意字符串/Windows 物理触控板及当前已批准浏览器兼容范围，不重新引入已取消 Chrome119 专项。额外组合反例：过渡 .4 时撤权立即清除双 Canvas、旧 target 延迟返回不得覆盖、反向到0不增加 history、用户缩放同时改期保留锚与事件、跨入窗口 interval 保留、主题改变不留旧色、两个 surface 同一 occurrence 显式查看同步但风险独立。纯逻辑采用固定时钟/测量 fixture、DOM/Canvas 对同一 RenderPlan 的几何等价与真实视觉基线测试；实际相机曲线/性能和宿主验证必须在获准工程进行，不能以本文公式或原型截图替代。未执行代码/测试、独立 Agent 或图渲染；未修改冻结资产、任务或权限。下一步 DD-09.3 开放业务空间与跨模块 locator、会话贡献及可信显示交接。


### 5. DD-09.3 开放业务空间、跨模块定位与会话原生融合（Proposed，2026-12-09）

基准 49bc7a271f6b57eeeabe097a465702fd666d9482，实读 GOV-001/002/003、§9 开放空间与会话、§13 B、§17 DD04、§20 DD07、§22/1–4、[CTX-01B/C、CTX-04](../../BUSINESS-CONTEXT.md) blob 432123b10d9a4a4a66db32a8334904bd6dacee0f、[PER-005/006](../../PERCEPTION-ARCHITECTURE.md) blob 2b9649bddb9685901e4d8cb0c3e6abfdef71f72c、FR。以 CTX/PER/C08 为领域权威，本节仅深化 presentation/capabilities/DSH 装配的私有软件接缝，TD02/03/04/05/06/07 部分证据。不新增 rc.2 类型、领域关系语义、任务工作台/系统 Adapter/第三方宿主或企业写入的实施授权。专业数据库、聊天、文档等只作为结构反例，不是本轮产品交付模块。

#### 5.1 结构对照及四种独立生命周期

GOV-003 对照：Atlas 中心插件（专业模块耦合观察 UI）；模块互相直连（依赖交叉、重复授权）；统一通用事件总线（查询/命令/所有权与恢复难确定，不可发布原始业务数据）；开放业务能力 facade + 独立专业 surface + 宿主原生贡献。推荐第四种，沿 §9/13 已确认方向；事件驱动使用 DD03/04/06 的已授权 view invalidation/subscription，不把 event bus 当 API、授权或命令确认。可按需共享 UI 原语与业务组件语义，不要求共享 DOM/布局/Store。关闭 Atlas，其他授权消费独立；卸载专业模块不删除事实或停止后台。无新增通用插件市场、schema-driven 页面引擎、二级 router、消息总线或第二聊天 UI。

```mermaid
flowchart TD
 subgraph S[Independent business surfaces]
  A[Atlas workbench]
  C[Native Agent session]
  I[Integration review]
  F[Future task / professional module]
 end
 subgraph CL[Presentation package]
  VC[Authorized View Client]
  LC[Locator coordinator / observation restore]
  RC[Approved presentation descriptor and renderer adapter]
 end
 A --> VC
 C --> VC
 I --> VC
 F -.approved later.-> VC
 A --> LC
 C --> LC
 F -.-> LC
 RC --> A
 RC --> C
 RC --> I
 RC -.-> F
 subgraph H[DSH host adapter]
  SLOTS[Client modules / UI slots / conversation]
  NAV[Native navigation / observed destination]
  G[Gateway and caller / delivery policy]
 end
 RC <--> SLOTS
 LC --> NAV
 VC <--> G
 LC <--> G
 G <--> CAP[WorkNerve authorized capability facade]
 CAP --> CT[Context / read / locator]
 CAP --> P[Perception / observe]
 CAP --> B[Binding / explicit domain operations]
 CT --> D[Authorized Data / Reactive]
 P --> D
 B --> D
```

区分四个 owner：业务对象/关系/occurrence 由 T01–06 owner；已确认 Binding/WorkScope/immutable Attribution 由 CTX；展示定义/renderer registration 由获准 client module 与 native scope 生命周期；展示实例/locate transaction/临时交互及订阅由 presentation mount owner。注册 renderer 不授予查询，打开 UI 不变更 Binding 或执行，关闭 UI 不删除关系；模块活跃、业务对象有效、用户有权、宿主可导航是不同条件。外部 Adapter 仍只提供 SDK/ReadPort 获准数据与映射，不能自动注册 trusted UI 或取得 DOM/Agent context。第三方 UI 代码属于高信任宿主插件，必须经过独立审查、安装、兼容及明确授权；同进程 JS 并非安全隔离。未受信企业制品只能用已登记安全 DTO/内置 renderer 或明确阻断，不通过传组件函数/HTML 规避 ED06。

#### 5.2 开放 capability 使用及组件贡献合同

复用 §13 capability facade、DD04/06/07、§22/2 ViewClient，而非新建公开服务/全局 service locator。能力按调用意图组织：

| 能力 | 实际复用 owner | 消费限制 |
| --- | --- | --- |
| query/resolve/evidence | DD04/CTX current authorized view | 已声明查询/字段、目的地、预算、basis；不开放 SQL/全部 journal |
| subscribe/observe | DD04/06/PER view + explicit observation receipt | 订阅按 scope/lifecycle；挂载/打开/滚动不是 seen |
| locate | CTX Locator/Binding + surface adapter | 当前合法 target/路径/宿主能力，导航无执行副作用 |
| propose/confirm association | 已支持的原领域 owner，如 CTX BindingPort | exact candidate/版本/可信确认；新关系语义需独立评审 |
| present | 已批准 presentation schema/registry + authorized view | 选择登记 componentKey/参数；不任意生成代码、读取原始数据或修改事实 |

前端内部可逆接口（示意，复用已确认 Result/EntityRef/SessionKey/ObservationRef/ViewRequest，不新增 wire ABI）：
```ts
type SurfaceKind = "workbench" | "session-inline" | "session-panel" | "professional";
type PresentationMode = "current" | "historical";
interface PresentationRequest {
  componentKey: string;
  targetRef: VerifiedTargetRef; // candidate reference, not proof of access
  mode: PresentationMode;
  occurrenceRef?: ObservationRef; // required where historical event is presented
  surface: SurfaceKind;
  params?: unknown; // validated by registered per-component schema, bounded
}
interface PresentationDefinition {
  key: string; version: number;
  allowedSurfaces: readonly SurfaceKind[];
  acceptedTargetKinds: readonly string[];
  allowedModes: readonly PresentationMode[];
  // trusted registry maps to fixed authorized query and typed renderer
}
interface SurfaceRenderer {
  // render only already approved typed descriptor and authorized view state
  mount(ref: AuthorizedPresentationRef, owner: MountOwner): Disposable;
}
interface PresentationResolver {
  prepare(request: PresentationRequest): Promise<Result<AuthorizedPresentationRef>>;
}
```

VerifiedTargetRef 名称只表示既有可解析引用类型，不接受客户端自证权限；实际 caller/session/turn/purpose/destination 从 trusted host gateway 获得。定义由获准版本代码登记，组件 key 命名空间化、版本和实际 artifact 来源绑定，重复/conflict 拒绝，不允许静默覆盖 built-in；renderer 和 definition 必须匹配支持版本与 surface；schema 不兼容或卸载时安全 unavailable，兼容降级须证明不会扩大字段。服务端仅登记允许的业务组件 schema/query/surface 与安全策略；客户端以 native UI slots/renderer/owner effect 装配，不建设第二通用 UI registry，只持 WorkNerve 的最小 typed mapping。renderer 注册不拥有任何服务端授权；client payload 不包含任意 query、handler 字符串、脚本、raw URL、secret、未获准全量企业信息。每次 mount/reopen/current refresh/locate 都重验当前授权；历史呈现引用也按当前授权和 session retention 检查。输出描述引用须有可校验的当前基准/主体/目标/组件版本/目的地；引用可以是 opaque locator，绝不是 bearer credential，模型/客户端重传不能提升权限。Agent 自由文本/ tool JSON 无法动态注册 renderer、启动外部程序或创建权威业务边。

首切片不强制全实现以下清单；按 FR09/10/13 的实际宿主能力及授权任务逐项落地：business-summary（获准需求/阶段状态与下一节点，current）；event-detail（已发生事实/证据/发生日期，historical）；session-binding（当前合法关系与选择目标入口，current）；operation-progress（ED02/04/06/07 owner checkpoint/receipt，current 与已证结果 historical）；knowledge-review/person-policy-preview 走 DD09.4 的可信确认，不由模型卡片直接批准。按 surface 调整密度与布局，同一 DTO/locator/业务 ID 不要求同一 React component。复杂 SQL 编辑器、专业文档编辑等应留专业空间，session 只呈必要摘要/定位，不把全部专业应用塞进消息流。后续通用贡献需求按 GOV-003 实证再决定是否提取更多接口。

#### 5.3 Locator coordinator：解析、打开、验证、返回

复用 CTX-01B / DD07 原生 SessionLocator、DD09.2 observation history，不新增第二业务关联或统一业务树。分离目标身份（EntityRef / SessionKey / 既有 occurrence/evidence/version ref）与导航提示（surface、scopeHint、focus、timeHint），后者不得决定实际权限、事实身份或层级。专业资源以其获准 namespace/source/native ref 或现有 evidence/source locator 表达，未知新类型不得冒充 Canonical EntityRef。不能存硬编码 URL、端口、标题或 cwd 当身份。

```ts
interface LocateRequest {
  target: VerifiedTargetRef;
  preferredSurface?: SurfaceKind;
  focus?: "object" | "occurrence" | "evidence";
  origin?: ObservationOriginRef;
}
interface SurfaceLocatorAdapter {
  open(target: AuthorizedLocation, signal: AbortSignal): Promise<NavigationResult>;
  // NavigationResult distinguishes requested / observed / unavailable
}
```

接口为客户端协调候选；真正的 resolve 权限和目标路径由原 CTX/host/owner 决定。前端单个导航意图使用 local generation 和 AbortController，原位合法观察参数保存为 return origin（业务空间、scope/稳定 ID、镜头、筛选、选择及详情滚动；session 采用实际可支持 anchor），不保存企业数据快照；只有当前政策允许的引用才可持久化，否则仅本 mount 内使用。resolve current caller+target+actual destination -> choose approved available surface -> stage open -> observe actual target -> commit navigation/history once；void/accepted request 不能当 observed success。快速 A/B 取消 A，native host 若无法取消迟到 open，需在执行前序列化和验证实际 selection，不能仅靠本地 token 宣称阻止宿主跳转；不能满足 latest intent/无副作用则阻断该入口或安全人工导航，记录 H1 实证。失败保持原合法空间；返回重新解析当前权限及目标，过期/删除/归档/撤权按安全可用祖先/根/历史路径处理，外部 unavailable 不区分隐藏/不存在；禁止重新创建会话、自动 resume/prompt/fork、改变 WorkScope 或业务状态。跨空间 locate 与 Atlas enter/back history 可通过 origin reference 协调，不修改原 P2 手势；不保证 native host 支持精确消息滚动/跨工作区，实际支持才提供。外部源仅使用已批准 locator/允许 origin 的真实链接，禁止任意模型 URL/未知协议及泄漏 token，不能伪造原生跳转。

```mermaid
sequenceDiagram
 actor U as User
 participant O as Origin surface
 participant L as Locator coordinator
 participant C as Authorized CTX / Binding
 participant H as Destination native adapter
 U->>O: Explicit open related target
 O->>L: Stable target + safe origin params
 L->>C: Resolve current scope / access / destination
 alt target allowed and supported
 C-->>L: Authorized location
 L->>H: Open with current navigation generation
 H-->>L: Observed target or requested / failure
 L->>L: Recheck current intent, commit once only on evidence
 else unavailable or stale intent
 C-->>L: Safe unavailable
 L-->>O: Keep authorized origin / safe reason
 end
 U->>L: Return to origin
 L->>C: Resolve origin with current authorization
 L->>O: Restore lawful observation parameters or fallback
```

#### 5.4 会话中的业务组件：本地 UI 和模型上下文严格分离

本轮实读固定 DSH da0d9842537f4ce472691d53ad9467eaa5a0b0a8 [conversation.md](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/docs/subsystems/conversation.md) blob fcab4a382e11b44fb5fab48bd4a09266c9a7ee20：business-owned definition match/start/update、stable context.key、anchorSeq、buildViewNode、conversation.chat.node keyed slot、visibility hidden、history prepend/replay、受限 Location hook；[navigation.ts](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-workspace/src/client/navigation.ts) blob 4a7051e1ce510842771da9cd8ed2c8fce4db10f3：UiWorkspace.openSession(SessionTarget):void；[view-registry](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-conversation/src/client/conversation/view-registry.ts) blob 1abf07a5e3d10b82869dd8f2f2d827be1453fad1 与 [interaction-registry](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-conversation/src/client/conversation/interaction-registry.ts) blob bd909da841b71da50455f91f4b3396515af5f155：duplicate 拒绝、注册 disposer；renderer.ts blob caae9de6a964a81d1b485b42987d9891d15d586b HostObservable。沿 §9 VSCode provider/reveal/dispose、Mattermost Jira/GitHub 独立专业 UI + sidebar/menu/引用对照；本轮未重新执行上游。上述是固定源码能力，不证明实际 DSH 安装版有 native business node 或可信 UI-only event channel；不 copy 第三方代码，不引入依赖。

首选方案：用户在会话面板明确选业务对象，或 Agent 在获准工具操作中提出登记 PresentationRequest；可信 resolver 解析合法目标与目的地，若获准则交付最小安全 presentation ref/receipt，native session component 在本地通过独立 ViewClient query/subscribe 取得当前获准 DTO。持久会话 event/node 只在宿主保留/共享/模型路由策略确实允许时保存必要展示引用及安全 anchor；不要把完整业务 JSON 藏在 node.data/tool result/hidden DOM；引用及存在性也需许可，opaque 不代表无敏感性。若持久引用允许，稳定 presentation instance key 与 native anchorSeq 固定；会话 replay definition 为纯 projection，不触发命令、外部 read 副作用、Agent 运行或新业务事件；实际 mount 可发独立获准读，history 不重复创建提示或动作。若只能证明临时本地面板路径，则使用 native scoped panel，不持久化；若连 UI-only 也无法证明，禁止交付受限 payload，按权限退化为安全 locator/独立本地专业页面或 unavailable。模型可见结果按 CTX-04/DD02/DD07 独立 delivery policy，不能以 UI 成功展示推断模型可读；模型若无权获知引用存在只得到安全 unavailable 或无敏感 receipt。未获准内容不入持久宿主历史，不声称能撤回已发生外发。

```mermaid
flowchart TD
 A[Explicit user / scoped Agent presentation proposal] --> R[Trusted resolver: schema + caller + target + destination]
 R --> U{Local UI permitted and isolated?}
 U -->|yes| V[Authorized UI-only ref]
 V --> C[Native slot / renderer]
 C --> Q[Current authorized view client]
 U -->|no| F[Safe local page / locator or unavailable]
 R --> M{Model delivery separately permitted?}
 M -->|yes| P[Minimal approved tool result or context]
 M -->|no| N[Non-disclosing response]
 V --> H{Host retention / replay allowed?}
 H -->|yes| S[Minimal safe history anchor]
 H -->|no| T[Ephemeral scoped panel only]
```

Current card 标记当前状态/更新时间/覆盖/质量，随当前合法订阅更新，原 target 固定；historic card 锚定已发生 occurrence/执行 receipt/证据版本，不把当前风险/日期覆盖过去结论；历史证据不可用显示限制，不能伪造旧快照。历史展示引用/当前 view/业务 event 身份独立。未获准的历史数据不回显，即使原会话曾显示。组件重新挂载/重连只读当前授权基线，不重放 historical arrival，不因打开自动 seen。显示与绑定、当前工作目标、每轮 attribution 分别遵 CTX-01C；切换 WorkScope 只影响未来执行，不让原卡片自动指向新业务对象。会话和 Atlas 的同一 PER observation 显式查看调用原 receipt，静态风险仍独立；多个 surface 同时显示合法条件是多个 representation，不重复制造 event。正常订阅不自动创建会话消息、不自动唤醒 Agent；即时通知沿 PER policy。点击“在工作台查看”只是 locate；点击“关联当前会话”调用 Binding propose/confirm；明确选为当前工作目标可与首次显式绑定合并确认；不能每次页面跳转自动关联、重复授权或修改默认 scope。操作表单仅通过已批准域 command + trusted confirmation，DD09.4 细化；不开放任意执行 API。

#### 5.5 工程组织、贯穿实例与验收

复用 §22/1 presentation/experience/client-view、observation；在 observation 内实现 locator coordinator 与 origin restore，composition 内维护批准的 component descriptors/renderer bindings；features/workbench、binding、integration、perception 分别提供各自 typed projections/components，不互相 import private UI。dsh-plugin/src/client/surfaces 适配实际 native slots、conversation definition、uiWorkspace/session navigation、lifecycle；backend facade 仅复用已确认 capabilities、DD07、DD08；contracts 只在真实 shared DTO 需要时新增/调整私有版本，不能复制 rc.2 或扩大公开 API。候选路径不是强制空目录。build/unload 先停止新 contribution/locator admission，释放 native registrations 和 view handles、取消 mount generation/请求/返回候选、清理受控缓存；重装同名不同版本不沿用旧 descriptor/批准，保留真正合法的业务 Binding/事实；无 UI 与 backend 独立运行继续。若 native 入口缺失，先在独立测试 harness 证明语义/接口并按真实宿主能力降级，不能以 harness 通过 FR10。

固定合成 R-101，系统 A/B，U 与两个合法同名会话 S1/S2 关联开发/整改目标（稳定 SessionKey 不按标题匹配）；初始在 Atlas 日期 12-18、当前查看 A，明确打开 S1，观察实际宿主目标；不会自动发送 prompt 或选择 WorkScope。S1 用户要求显示 R-101 当前状态，经 resolver 本地卡片查询，随后权威排期改12-20，实时卡片和 Atlas 同一合法 view 逻辑更新，历史改期事实锚定真实发生时间；未挂载 Atlas 不影响 session view。S1 已有历史执行 K1，新的 WorkScope 切 B 不重绑 K1 卡片或改变历史归因；从会话定位改期事件，保留 origin，返回恢复合法会话与原观察参数。可明确查看 occurrence，根/深层/会话统一 seen，逾期/部署失败独立。若另一个专业模块读取 R-101 授权摘要且合法引用其自身业务资源（如文档版本或讨论 permalink），按原领域证据/关联契约；无支持关系或审批，仅候选/不支持，不自动生成需求完成。未来专业模块新增不需修改 Atlas engine；不要求当前实际实现该模块。

独立预期复用 CTX B14–18、CTX X03/04/05、PER-005/006、C08、FR08/09/10/13、P2 I01/I03/I04/N05/A03（以各原权威用例为准，不新增门槛）：①同名 S1/S2 稳定 ID、打开仅导航、快速 A/B 与迟到 native confirmation、归档/删除/断连/跨 workspace、业务/宿主任一撤权拒绝；②关闭 Atlas 后 session 持续合法查询/订阅，退出 session 释放 owner 不停止后台，重复注册/不兼容/卸载安全退出；③本地 UI 可读而模型禁止时检查实际 tool/history/prompt/transport 不泄漏，历史引用也须获准；若不能证明隔离，按分支拒绝；④当前卡片更新而历史事实不改，reload/prepend/replay 无重复执行或 arrival，切 scope 不改变历史卡；⑤同一事件跨多个 surface 显式查看只提交一次合法 receipt，独立风险不清除；⑥伪造 key/schema/target/caller、越权目标、未经批准 UI code/URL、旧 generation/guard，必须拒绝且无泄漏；⑦专业模块/未来任务空间只通过 capability/locator 接缝消费，静态 import 审计及独立最小 fixture 验证不依赖 Atlas 私有代码；新增真实业务语义仍走领域治理，非要求零修改；⑧locator 恢复合法观察位置、跨层/未挂载目标、目标消失时安全降级，不降低原冻结交互。证据需真实宿主支持版本、Web/Desktop、native selection/slot/identity、实际 UI-only 路径/retention、生命周期及权限测试；无实证不声称可用。无新工程任务、依赖或实现；#24 等依既有任务授权。未运行代码、真实 DSH/独立 Agent 或 Mermaid 渲染。DD09.3 仍 Proposed；下一轮 DD09.4 深化企业接入、业务知识核实、个人策略预览确认、诊断恢复与真实入口，随后 DD09.5 / DD01–09 联合收敛。


#### 5.6 源码级深度融合、资源组织及宿主体验可替换（逻辑方向 Accepted / 具体技术设计 Open，2026-12-09）

用户随后明确认可本节逻辑方向，并指出尚未完成详细技术设计。下列原则不构成具体 Fork、框架、API、资源模型或 UI 实施方案的确认。用户明确开放空间不仅指独立页面/组件/接口：为快速复用成熟开源能力，可以 fork 并改造专业项目，重组资源管理及 UI；会话 UI 与宿主资源划分亦可按实际目标调整。以 GOV-003 复审 §4、§9、§22/5.1–5.5；此前“不默认维护 DSH fork”是实施默认而非禁止重构或 fork 的永久约束。保留 [产品路线](../../PRODUCT-ROADMAP.md) 已确认 DSH-native、业务内核独立、真实宿主验收、首切片范围；本节允许提出源代码级与宿主级融合候选，不等于决定立即 fork DSH、另建宿主、开发数据库管理、系统级资产、其他 Agent 或企业写入。Atlas 4.5.6 冻结观察体验保持有效，宿主其他界面可评审改变。重大宿主/产品改造、依赖和版本路线须独立 ADR、用户确认及工程授权。

**目标是组合后的完整产品体验，不是保存各上游应用的原有 UI。** 评估四种融合深度（无固定递进顺序）：接口/服务复用；原生页面/组件贡献；源码级专业能力提取或 fork（可删除原 shell、重构资源分组和 UI，保留实际有价值的专业内核）；宿主级改造（调整 DSH 导航、资源呈现、会话视图、输入或模块装配，必要时评估可维护 fork）。按 GOV-003 比较整体目标结构、授权、专业能力、上游升级和安全修复、运行资源、独立验证与长期成本；不因局部最小补丁而排除更合理整体改造，也不以 fork 越深越好。每个接入项目独立选择保留/替换/桥接边界，不能把所有第三方应用都强制纳入同一前端技术栈或进程。

源码/成熟产品对照：固定 DSH da0d9842537f4ce472691d53ad9467eaa5a0b0a8 [ui-workspace slots](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-workspace/src/client/contract/slots.ts) blob 7cba1a7697b645f25b56d90ad3060486a0030839（workspace directoryFlow、session row/actions）；[ui-conversation slots](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-conversation/src/client/contract/slots.ts) blob ea9c71386ef09244787d70b292ea7af3b80ae803（main.conversation、conversation.session/header/view/composer）；[ui-chat slots](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-chat/src/client/contract/slots.ts) blob 7e5593be0f4ef11587bf164ae78607234746db60（chat.flow、aside、node、actions 等）；[LICENSE](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/LICENSE) MIT，blob c1f7a78e89e4e4dc7b86664c3b3c76eb5eee1785。证明上游可改造且有多种原生接缝，不证明所有单一 slot 都允许任意安全替换/当前安装版兼容；仍须审核依赖与商标/分发条件。开源数据库例：[CloudBeaver Community](https://github.com/dbeaver/cloudbeaver) README Apache-2.0，[frontend overview](https://github.com/dbeaver/cloudbeaver/wiki/Frontend-technical-overview/083524119540a7c6b3276fd0ea5d598f2fec825c) React 独立 plugin 构建、SQL editor/connection 模块，[server architecture](https://github.com/dbeaver/cloudbeaver/wiki/Server-architecture) Java/DBeaver headless 服务。可考虑保留专业查询/驱动/编辑能力而替换导航与外部体验；不假定可直接提取任意包、OceanBase/Oracle 驱动适配、企业版能力免费或全部依赖同许可，尚无选型/完整许可审计/运行实证。Code - OSS [源码仓库](https://github.com/microsoft/vscode) MIT 与 [官方发行差异](https://github.com/microsoft/vscode-wiki/blob/main/Differences-between-the-repository-and-Visual-Studio-Code.md) 说明开源核心与产品装配可分离，不能把微软 Marketplace/专有组件分发许可一并继承。仅架构参考，未引入代码。

```mermaid
flowchart TD
 subgraph UX[Unified product experience - approved host composition]
  NAV[Resource views / navigation / workspace]
  CHAT[Native or redesigned conversation UI]
  AT[Atlas frozen observation space]
  PRO[Professional spaces with adapted UI]
 end
 NAV <--> CHAT
 NAV <--> PRO
 CHAT <--> AT
 subgraph ADAPT[Integration boundaries]
  HA[DSH native contributions / reviewed replacement or fork adapter]
  PA[Professional project integration adapter]
  RV[Authorized resource projections / locator / context / binding]
 end
 NAV --> RV
 CHAT --> HA
 PRO --> PA
 AT --> RV
 HA <--> HOST[DSH session / agent / tool / execution owners]
 HA <--> RV
 PA <--> ENGINE[Reused professional engine / native resource owner]
 PA <--> RV
 RV <--> CAP[WorkNerve capabilities / current authorization]
 CAP --> CORE[Independent business kernel / perception / integration]
```

资源统一的是识别、上下文、合法关系、定位和体验，不是强制一个数据库/一种实体/一个管理树。区分：①业务对象（需求、阶段、任务，既有 Canonical/Context 权威）；②长期系统资源（连接配置、环境、项目、文档等，专业模块/未来系统资产 owner；资源可存在于需求之外，按真实获准关系供多需求/系统使用）；③执行与会话资源（原 DSH SessionKey、TurnAnchor、工作目录等实际 host owner）；④用户观察组织（按系统/环境/功能/最近使用/当前工作目标等可选视图、收藏/分组，非正式业务关系）。连接凭据由独立可信 credential owner 管理，引用不是 secret 或授权；系统分类/标签/业务关系不继承权限，不从目录、标题、显示路径推断身份、系统归属或环境。资源视图候选基于各 owner 的受限 list/resolve/locate + authorized association，不新建万能 Resource Registry/Canonical entity 或复制连接/文件/会话原始数据；未支持的长期资源类型及系统关系留系统级 Adapter/任务专项独立设计。需求仍是当前 Atlas 最高观察维度，新的资源导航不改变正式需求层级，也不强制系统资产树。后续允许替换原生资源管理 UI，而非永远外挂一套平行树；通过各 owner port 提供视图和明确操作。任何新增创建/编辑连接/资源或执行权限均需领域专项授权。

合成例（非交付承诺）：复用 CloudBeaver 或其他获准开源数据库工具的连接管理、驱动、SQL editor、结果表等经过选择的专业能力；在 WorkNerve 原生或改造后的专业空间提供按系统 A/B、开发/测试/生产及当前工作目标的**获准投影**，保持合法共享连接引用而非按需求复制账号；可从 R-101 或关联会话定位相应资源、从查询界面查看当前业务上下文及返回会话。保留原专业资源 owner 的配置/执行安全（独立环境、真实账户、最小权限、必要确认）；不把查询、打开连接、测试通过或 Agent 提议等同正式需求状态；查询结果默认不外发、不得自动进入模型/会话持久历史，获准执行证据走原领域契约；数据库管理/SQL 写执行/生产环境访问均不由本次设计授权。此例不要求接入 CloudBeaver 的整个 Java 服务/独立登录/AI 聊天，不因免费开源就必须选它；比较现成 DSH 插件、API 复用、专业子模块提取、独立服务+统一 UI 或 fork 后再选择。

**会话 UI 的改造边界：** WorkNerve 可以按需要重构会话导航/分组、关联业务信息、会话头部、侧栏、消息流/业务组件、工作区及 Composer 体验；不要求保留原有 DSH 外观/资源管理方式。优先将 native host 的 session/turn/step、AgentLoop、工具调用、权限提示、模型交付、真实运行/中止/恢复能力作为执行内核，而 UI 作为可替换产品呈现层。可使用已批准 slots/替换模块；若不能实现合理目标，允许评估重组/重写 UI 模块或 host fork，保留原会话 identity/日志与执行归因、不重建竞争 SessionStore/AgentLoop、不把消息渲染成执行权威，原有授权/停止/错误/工具审批等关键能力必须可用。跨原生视图与定制视图切换需真实验证导航、历史、fork、并发 turn、输入/停止、工具审批、资源卸载、UI-only/model/retention 安全以及可迁移性。原生 DSH 客户端支持的功能与需改源码的功能不得混为已可用。

工程治理候选：每个深度融合项目记录 upstream repo/固定 commit、许可/NOTICE/依赖/商标/免费开源可审计性、保留与替代的能力及数据 owner、明确 seam/patch 范围、构建与发布方式、上游安全更新/冲突及迁移/退回、独立验收和维护 owner。可独立维护 fork 或版本固定的可复现源码/patch，主仓库保存 WorkNerve 契约/装配与可追溯依赖，不将整套第三方源码无序复制进 core；实际选择按构建、隔离、维护成本，而非规定每个项目一种仓库结构。宿主可替换 UI/插件装配版本与业务契约独立，禁止运行时任意覆盖核心或让普通企业 Adapter 注册高信任组件。重大改造前对照现成扩展/模块替换/结构调整/fork 的长期收益，确认必要能力、升级/撤权/故障隔离，按已授权任务渐进落地；不立即实施任何 fork，不将未来资源管理、专业模块或宿主 UI 改造加入现有 FR/P2/EP。独立反例：卸载专业模块不影响 Atlas/Agent 核心；同一连接引用被两个系统合法使用仍各自核实授权；改分组不改源身份/正式状态；会话 UI 替换前后同一 native SessionKey、TurnAnchor、审批及恢复行为不变；无 UI-only 隔离不得泄漏企业数据；上游更新失败可停用或回退到已批准兼容版本（不恢复已知安全错误）；移除集成模块不损坏业务内核。实际工程、性能、版本兼容与许可需独立实证，本轮未运行/修改源码或新增任务。


#### 5.7 深度融合的公共装配技术接缝（Proposed；专项技术设计 Open，2026-12-09）

基准 3e193e0a3c543ffd5b8e3258fb7c6d82ce5ff2e8。区分本次 DD 的共享结构与未来具体项目详细设计，不能将 §5.6 逻辑方向当工程就绪。按 GOV-003/002，当前确定能够约束后续实现的最小公共技术边界，而不是提前实现通用专业应用接入 SDK 或完整资源管理器；未来若具体工程反例揭示共享结构问题，重新审视并按 ADR 变更，不以兼容旧接缝否决合理目标结构。

**实际装配入口证据：** DSH 固定 da0d9842537f4ce472691d53ad9467eaa5a0b0a8 [web-app patch](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/bundle/web-app/cordis.patch.yml) blob 94199b292fd65803451f74a4cd968e3a1ac1bed5、[base patch](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/bundle/base/cordis.patch.yml) blob 163c06e7686a54f4a904096cc91f60ec1f199623：profile/bundle 通过 row id 覆盖，config 整体替换而非深合并，激活按服务依赖而非行序；dsh.client rows 由 module loader 装配 browser roster；[ui-conversation package](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-conversation/package.json) blob 64b273f03225e699404366880244a58fd314fd25、[ui-chat package](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-chat/package.json) blob b484a9e825a5865ee615cfcce05a77ecf2b52a0b；二者分别拥有 shell/composer 与 chat target/node，声明 ./client export 和 dsh.client.inject；[entry-lifecycle](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/modules/src/client/entry-lifecycle.ts) blob 81b99768fadde3634dff3f199edad1aae8b08949 释放 runtime/fiber。故应优先验证实际 profile 装配和模块依赖是否可安全替换，不凭 slot 名称推断替换一定可行；若不满足，可设计受审源码重组或 fork。固定源码不等于真实安装版验证。

| 技术接缝 | 当前约束（候选） | 具体专项仍须决定 |
| --- | --- | --- |
| 构建与依赖 | §13 pnpm workspace/现有 packages；宿主集成由 dsh-plugin 组合，纯 worknerve/contracts 不 import 第三方 UI；依赖固定版本/commit、可复现产物及许可记录 | 实际 fork 仓库、构建工具、依赖替换与离线分发 |
| 前端融合 | 共享 §22 client-view/observation/ui tokens/composition；可信 React singleton 与 scoped CSS、native registration/disposal；其他技术栈可独立呈现并使用受限桥，不直接注入任意脚本 | 具体组件拆解、页面布局、样式迁移、native slots 或替换模块 |
| 专业后端 | 不同语言/执行器允许独立进程；由实际专业 owner 提供有类型的窄接口及隔离、取消、资源配额；WorkNerve 只经批准 capabilities 获取业务 context/locator/证据 | 真实服务 API/IPC、进程生命周期、数据 schema、凭据及执行控制 |
| 资源组织 | 通过现有 authorized read/resolve/locator 的组合，显示稳定 owner 引用，不复制资源真源，不由分组继承权限；新系统资产关系由未来专项 | 系统资源实体、连接/环境结构、配置共享与授权、资源管理 UI |
| 会话改造 | DSH 的 session/turn/tools/Agent 执行权威保持，presentation 与 host bridge 分离；确定替换版本及全部原依赖、实际行为回归 | 真实受支持 DSH 版本、完整 UI 源码依赖与替换 profile、迁移及目标交互 |

实施结构示意（不是创建目录或新接口 ABI 的授权）：现有 packages/dsh-plugin/src/client/surfaces 与 backend host bridge 负责原生装配；packages/presentation/src/experience 与 composition 负责统一呈现/定位；具体专业项目在获准后拥有自己的独立实现及 integration adapter，依赖 contracts 或实际 host 接缝而非 worknerve 私有核心。可独立维护上游 fork，装配层只引用精确产物；必要时调整物理结构，经 GOV-003 评审。专业组件使用 §5.2 PresentationDefinition 与 ViewClient，跨空间使用 §5.3 Locator；不另外建一套通用专业模块运行框架、资源总线、会话仓库或默认服务代理。首切片无需实际第三方专业项目来证明 API 通用性，先验证 native Workbench/session 两个消费者和真实 DD07/09 契约。

```mermaid
flowchart LR
 U[Reviewed upstream sources / locked artifacts] --> C[Approved DSH composition and integration adapters]
 C --> F[Professional UI / host UI]
 C --> E[Professional owner or execution service]
 F --> P[Presentation and locator]
 P --> A[Existing authorized capabilities]
 E -->|explicit scoped evidence / context| A
 A --> W[Independent WorkNerve core]
 C --> H[Native session and agent owner]
```

具体深度融合启动时必须交付源码依赖/能力保留清单、合理替代结构对照、真实 UI/API/权限/存储/进程接口与时序、精确版本构建/升级/迁移、失败回退和独立验收；仅有开源仓库及逻辑图不能标 Task Ready。源码改造失败不得影响独立 WorkNerve 权威数据；未知执行结果查专业 owner receipt 而非盲重试；撤权停止受管数据交付，失败回退不恢复已知错误。实际 DSH profile 替换、React 构建、专业服务、资源模型、会话 UI 详细设计和真实版本兼容均 Open；本轮无实际代码/Fork/依赖/任务或新增 FR。先回归 DD-09.4 当前企业接入、知识及个人策略交互详细设计，随后 DD-09.5 / DD01–09 综合收敛；具体专业应用和宿主级改造在相应范围确认及实际选型后深化，不为未来功能阻断当前 Connected Perception，也不虚报这部分详细技术设计完成。


### 6. DD-09.4 业务交互、可信确认与恢复（Proposed，2026-12-09）

基准 95735046ae68c44d31a9ce1f1bcc887b26761057；复核 GOV-001/002/003、§19/2.1、§20、§21/2–7、§22/1–5、PER-002、T05 §5、ED02/04/06/07、FR。承接用户已确认的低打扰、确定性个人策略优先与开放业务空间方向。企业接入/知识/个人策略/反馈的领域状态仍由原 owner 维护；本节给出实际交互入口、typed command、预览、并发与恢复接缝，不新增审批系统、通用 workflow engine、推荐服务或业务写入。Atlas 冻结主观察空间不改变；后续专业资源/会话深度改造仍 Open（§5.6–5.7）。

#### 6.1 用户入口与任务组织

GOV-003 比较：全聊天（难准确对比证据、审批及恢复），全管理后台（打断用户工作、重复 Agent 操作），独立流程平台（重复 owner 状态），会话驱动 + 专业结构化组件 + 持久领域状态。推荐最后一种。入口为候选位置，按实际 DSH slot/现有工作台实现，不锁定新 shell 或产品视觉。

| 入口 | 首要内容 | 明确操作 |
| --- | --- | --- |
| Atlas 现有对象详情/获准设置入口 | 事实、证据、来源质量、当前关注理由 | 定位来源、关注/取消/排除、反馈错误；不在时间轴放配置流程 |
| 原生会话 | 提出目标、获准工程进度、必要知识问题、个人规则预览 | 核实/拒绝/暂缓、调整或确认具体候选、定位接入记录；不因消息文字执行批准 |
| 接入管理 surface | 目录、已安装制品、个人实例、真实身份/权限、baseline、覆盖及诊断 | 选择精确制品、安装、连接/认证、启停、恢复、版本升级 |
| 个人感知设置 | 有效规则及版本、已确认范围、提醒策略、覆盖限制 | 手动对象操作、编辑结构化规则、预览、确认、撤销；无模型也可用 |
| 维护者审查 surface | 待核实 claim、独立报告、候选摘要/精确制品、影响范围与修复证据 | 维护者核实/拒绝/批准、发布/修订；普通成员不获得这些权力 |

接入进度视图由 ED02 inspection checkpoint、ED04 build status/independent report、ED06 installation/instance/lifecycle journal、ED07 case/revision、PER Profile/receipt 的授权投影组成；操作引用+ownerKind 按 §21/7 查询，不建第二条 task/workflow 真源。可显示明确已完成阶段与当前阻塞，不估算 Agent 进度百分比；未知/未开始/不适用区分。会话可关闭，继续与否由已批准 operation 生命周期/宿主常驻能力决定，不承诺后台 Agent 运行。重新进入管理入口查询 owner checkpoint，禁止依赖聊天文字推断成功。不同入口同一 review/preview ref 共享有效状态，草稿本地有界；不要求在会话和专业界面重复确认。独立获准操作可继续，不因某个源或某个可选 claim 阻塞全局。

#### 6.2 可信预览和确认：复用 owner 契约，不将聊天回答当凭证

源码证据：固定 DSH da0d9842537f4ce472691d53ad9467eaa5a0b0a8 [user-questions README](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/interaction/user-questions/README.md) blob e2f02cf977605a26c7c187f16dbac5dcbc88f699、[ui-user-questions README](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/client/ui-user-questions/README.md) blob a29f3f4cd36e7e0eefbdbe79d104857e356bf9a6：ask/askTimed、answer batch/skip、approval intent、pending/continued/settled、重新连接与 tool call/history，调用方继续拥有授权和持久化。尤其 timed 后答复会 steer reply，closed Session 会 resume root agent；不能直接用此路径作为 WorkNerve 独立持久审批或无副作用后台恢复机制。候选：仅在正在运行的已获准 Agent 内用 native question 作不敏感/获准澄清；owner 可信确认通过经真实验证的本地 UI handler 或 native interaction callback（实际身份、精确候选、当前权限可证明且无意外唤醒/外发）。不使用 askTimed/late-answer 自动恢复工程，不把问答文本、tool result 或 approval intent 当通用授权。若 native 不能保证，使用独立本地专业控件，必要时仅安全引用引导；无法证明可信 caller/confirmation 则阻断相关写用例。无宿主实证。

共有的 UI 机制可复用已有 DD01 command receipt、DD02 trusted caller/confirmation、DD04 ViewBasis、DD06 profile preview、DD08 exact review。下列为私有客户端表示和 handler 映射，非新公有协议/独立审批对象：
```ts
type ReviewKind = "inspection-question" | "artifact-review" |
  "install-plan" | "profile-preview" | "feedback-export" | "upgrade-plan";
type ReviewPanelState =
  | { kind:"loading" }
  | { kind:"ready"; reviewRef:string; basis:ViewBasis; expiresAt?:string;
      allowedActions:readonly string[] }
  | { kind:"submitting"; requestId:string }
  | { kind:"settled"; receiptRef:string }
  | { kind:"refresh-required"; reason:SafeReason }
  | { kind:"unavailable"; reason:SafeReason };
// Illustrative client command; actual handlers dispatch to the owning domain.
// action/payload validated against the fixed registered per-owner schema.
interface ReviewCommandInput {
  reviewRef:string; expectedVersion:string;
  action:string; requestId:string;
}
```
ReviewPanelState 不是真实 owner 状态，ready 不保证可提交；allowedActions 为当前授权、安全投影的操作提示，不是能力令牌。固定 handler allowlist，不暴露任意 invoke、SQL 或自定义 approval。调用者/身份/权限/确认事件由可信 transport/host 验证，不能从客户端 body 或 Agent 参数取 actor、approval、fence。reviewRef 解析 owner 的 exact candidate/digest、主体/partition/workspace、用途/目的地、基准版本、适用语义、当前 policy/fence、expiry；服务端确认绑定实际明确操作和所展示精确对象，生成 trusted confirmation/receipt，不用浏览器布尔 confirmed。普通明确的关注/排除或其他已授权低风险直接操作走相应 owner handler，不强制全链 preview/modal；变更权限、知识核实、精确制品审批、启用/升级和模型提出的长期规则分别遵原契约。每个 owner 对应自己的 version/CAS 与 receipt；允许同屏展示或按一个明确用户意图提交符合原契约的组合，不将一个批准隐式扩展到其他权限/目的地/制品。批准拒绝或过期保留原有效状态，未获准对象存在性不泄漏。

```mermaid
sequenceDiagram
 actor U as User
 participant P as Authorized presentation
 participant H as Trusted application handler
 participant O as Domain owner
 participant R as Reactive / Context
 P->>H: Request exact preview or review
 H->>O: Resolve authorized candidate and basis
 O-->>P: Scoped view / reviewRef / allowed actions
 U->>P: Explicit confirm / reject / adjust
 P->>H: Typed intent + reviewRef + requestId
 H->>O: Verified caller and trusted intent / expected version
 alt current authorization and exact candidate
 O->>O: Short transaction / CAS / receipt
 O-->>P: Committed receipt or accepted operation
 O->>R: Relevant invalidation / next lawful view
 R-->>P: Current owner state
 else stale, revoked, conflict
 O-->>P: Safe refresh-required or unavailable
 end
```

提交前固定用户刚看到的候选，等待响应时不自动改变其含义；调整生成新候选，旧确认不可用于新候选。若事实变化仅属已确认规则下正常动态匹配，不要求逐对象确认；正在审查的预览若关键基准/影响范围/语义发生有意义变化须新预览，按 DD06 精确 basis/expiry 处理，不隐式放宽。submitting 禁重复点击但不是后端幂等保证；同 requestId 同 digest 重试查原 receipt，异 digest conflict；网络 timeout/未知结果先查询 owner receipt，不新建 request 盲提交；accepted/running ≠ completed。取消仅按真实 owner cancel/disable/defer 语义，关闭面板只是关闭，不自动否决/撤销或删除；未提交草稿可丢弃；已提交事务不能靠关闭 UI 撤回。所有响应以 request generation、当前 caller/scope、basis 验证，旧结果不能覆盖新界面；撤权立即清除受管预览/引用/缓存并阻断在途确认。错误状态区分 refresh-required、unavailable、unsupported、operational failure、unknown outcome；不凭前端缓存恢复旧批准。底层审批/实例状态按原 owner 事务恢复，不新增全局 review state machine。

#### 6.3 企业接入：复用已批准资产与未知平台两条路径

A 已有目录制品：用户选择获准企业资产空间/entry→CatalogService.refresh/resolve→AdapterManager.inspect（精确 artifact/version/digest、信任、能力/依赖、覆盖限制）→显式 install→IdentityBindingService.verify（获准实际 credential slot/源账号，不由模型填写秘密或猜身份）→configure→enable→独立 authorized baseline。安装、身份核实、启用、覆盖/运行健康分别呈现；不把“已安装”显示成“已连接/已同步”。若能证明持久许可且用户明确启用，可按既有 owner 顺序减少重复弹窗，不自动扩大权限。认证通过不保证所有能力可读。凭据仅在可信 Broker/本地安全入口输入，禁止发送到 prompt、聊天记录、review DTO、日志。

B 未知平台：用户明确目标/平台/获准方式→ED02 start/execute/checkpoint→必要语义问题集合→finish/候选 Profile→ED04 start/build/submitCandidate→独立 V1–V4/安全报告→获准维护者 exact approval/release→A。不是每个平台都从零生成 Adapter；已批准可复用能力先使用。若部分能力独立可证，通过原依赖闭合规则交付；未知与不支持清楚标记，不能用总百分比伪装成功。用户个人无维护者批准权时只可等待/获准反馈；不能让其普通个人安装按钮替代企业发布。运行同步由 Adapter Runtime 执行，不依赖 Agent 持续会话。

知识核实组件针对 ED02 InspectionQuestion（id/claimRef/question/evidenceRefs/impact/resolution/reviewRef），展示：真实获准证据与适用流程/版本；待区分的含义、反例、影响的 capability；选择 verified（具体语义值）、rejected、unknown 或暂缓；文字备注是证据候选，不是权限。可将独立问题分组并一次提交明确答案，分别记录核实结论及合法范围，阻塞问题必须处理或排除受影响能力。例 L/X 同 status=30：L 开发完成，X 待代码评审，未获证 Y 不映射。禁止用“30=完成”一次核实覆盖不同 workflow；人核实业务含义不等于独立验证通过。Builder 完成后维护者 review 显示 artifact/SDK/profile/rule 版本、适用能力、独立验证结论、限制及相对已批准版本差异、批准对象 digest；不显示隐藏 oracle/未经授权测试数据。修改字节或依赖必须重新验证/审查。普通成员看到合法安装状态/覆盖，不读取维护者私有审查记录。

#### 6.4 个人感知：结构化预览、直接操作和可逆版本

复用 PER-002 ApprovedSelector/PersonalRule/ProfileProposal、DD06 previewProfile/confirmProfile。手动规则编辑器仅展示可信已批准且当前授权的 selector/trigger（对象、系统、真实角色、直接必要关系、事件条件、有限持续时间、时效/纳入排除/投递偏好）。自然语言只生成候选；前端不执行任意表达式，不自行计算正式匹配数量、事件资格或风险。后端以同一规则求值器与授权 basis 比较 before/after，输出匹配理由、纳入/移出/保留、允许的提醒策略变化、冲突/未知/覆盖；数量仅在对应合法范围完整时精确，部分覆盖标已核实数量与限制，不回显被隐藏项。预览不启动越权采集、不生成通知、不改变当前 Profile；确认 CAS 生效后 Reactive 重算，已确认规则范围内新职责自动纳入，首次发现/范围扩大不批量合成实时事件。

固定 DD06 合成例：8 条合法且覆盖完整的进行中需求，旧匹配5，新匹配6=新增2/移出1/保留4；未连接测试源作为独立覆盖限制，绝不加进8条的精确总数。规则“本人负责系统或有已核实直接交付影响；普通部署成功仅历史；对影响测试的部署失败持续30分钟提醒（已确认条件与门槛影响规则）”。UI 展示理由和示例，用户改15分钟→产生新 proposal/preview→确认 exact 版本。确认后展示已生效 profileVersion/receipt，重算当前 view；不是承诺每个失败一定15分钟提醒，源数据/角色/影响未知时依 PER 限制。对象级明确关注/取消/排除不需 Agent；冲突排除需明确修改；临时查询不长期化。查看/编辑/撤销旧规则使用当前授权与语义，undo 是新版本不是回滚企业事实、权限或 seen history。普通成员指出“状态30映射错误”另走 ED07；不将个人确认与企业修订合为一个按钮。企业知识升级保持语义等价规则；无法证明等价暂停受影响选择器并提示重新预览，其他规则继续。无模型时已确认策略、手动关注和有限结构化编辑可用。

#### 6.5 诊断、反馈、恢复与交互状态归属

| 用户看到的现象 | 可信处理及可用操作 | 不能做 |
| --- | --- | --- |
| 认证过期/身份无法核实 | 当前实例停止不合法读取，连接入口重新认证，验证账号/epoch、合法 baseline | 用旧账号游标继续、要求模型接收 token |
| 403/权限撤销 | fail closed、立即清除受控视图及相关动作；只提示合法范围内的不可用/申请正常授权路径 | 把隐藏对象数量或旧详情返回 |
| 限流/连接失败 | ED05/06 按既有重试/暂停/退避，显示当前合法健康及下次机会（若可证），手动重试需 owner 许可 | 无限自动重试、假装同步成功 |
| 局部覆盖未知 | 合法独立能力继续；标出确切可证覆盖限制、原因、补充证据/接入入口 | 将缺失当零、删除或完成 |
| 疑似业务语义问题 | ED07 submit/triage，当前事实/证据的安全引用、用户描述与影响候选 | 普通反馈直接修改正式状态或自动外发 |
| 已核实知识错误 | C08 guard 隔离受影响输出；维护者 impact/revision/独立验证/批准/升级/实际 correction receipt | 仅因升级完成宣称恢复，回滚已知错误 |
| 个人提醒不符合意愿 | PER-002 直接对象操作或结构化策略预览；现行风险仍独立 | 触发企业 Adapter 修订 |
| 构建或安装中断 | ED04 attempt/ED06 journal 与真实 receipt 恢复，重新核验当前输入/权限/版本 | 自动重放未知副作用、根据聊天总结补写 |

从 Atlas 详情选择“这条信息有误”时，先获准展示当前对象/事实/源证据/规则版本及诊断，用户补充具体错误、影响与可核实依据；在已授权条件创建本地 FeedbackRef。导出/提交给企业维护者是独立 T05 §5.6 previewExport/confirmExport（明确目的地、精确允许字段、当前许可/digest/expiry），默认不自动外发；未授权数据/凭据禁止写入报告或模型。正常源变更、操作故障、语义缺陷、个人偏好分类沿 DD08 §3/ED07，不要求每条反馈经模型；未知保持待核实。case 状态与实际实例恢复分开；U 修复不宣称 V 已修复，关闭必须有对应 ClosureEvidence。诊断只输出可行动 typed reason、影响范围、last verified time（若获准）、合法 next actions；不把内部 stack/raw response 当 UI 或 tool output。

#### 6.6 代码承接与独立验收

按 §13/22 已有路径：presentation/features/integration（catalog/instance/operation status/knowledge review/feedback export panels）、perception（profile editor/preview/reasons/receipt）、binding（业务定位）；公共 experience/client-view 中仅抽取真实共享的授权 query、typed mutation/receipt reconcile、request generation 和错误呈现；composition 复用 §5.2 registered descriptors；dsh-plugin/client/surfaces 原生会话/本地专业入口，backend trusted gateway 映射已声明 command 到 worknerve 各领域 application owner。纯 rule/approval/credential/fence/authority 在后台，不在 React reducer 或 model tool 里。保持一个领域权威，不为所有表单建通用 approval service/表单 DSL 或新的跨域持久工作流。当前仅候选模块名，不创建空目录、依赖或任务。

测试沿原 ED02/04/06/07、T05、PER-002/005、CTX、C08、FR-01/07–13、P2 的对应项：①已批准制品 A 路径不重新调用 Builder；安装/认证/启用/覆盖分开，源失败不回滚独立实例；②L/X/Y 同状态不同语义，unknown 不能通过映射，普通核实不能代替维护者精确批准；报告/digest 改变拒绝旧审批；③批量答题 skip/close/timeout 非同意，原生 late reply 不隐式唤醒 Agent 或重放工程；④preview 5→6 /调整15分钟/未确认/拒绝/过期/并发两 surface/重复提交/断线未知 receipt/撤权/语义升级，确认前无 Profile 变化，确认后确定性运行与新匹配；⑤部分覆盖不伪造全量，UI/model/history/export 各目的地真实隔离；⑥普通对象关注不强制重复审批，查看不清风险，个人反馈与企业语义错误分流；⑦关闭会话后以 owner checkpoint 重新进入、取消与迟到结果、安装失败、修复 guard 和 U/V 独立验收；⑧既有 Atlas 视觉/手势/动效不变，真实 DSH native/local confirmation、焦点/卸载、无模型降级与 Windows 测试。使用固定独立 oracle、真实宿主 trace 和权限负例，不能靠组件截图或 mock 证明可信确认。实际宿主 API、UI-only/credential、独立验证环境、真实企业授权、性能均未实证；若关键隔离失败，按 GOV-003 复审受影响装配而非降低门槛。

本轮完成 DD09.4 静态候选软件交互接缝、具体页面职责、命令/回执及失败恢复设计；不宣称正式 UI 定稿、实际工程完成、T05/T06 退出或新任务授权。未运行代码/浏览器/独立 Agent 或 Mermaid 渲染。下一轮 DD-09.5 前端工程闭环及 DD01–09 贯穿审查：整合已有契约与验收入口、追溯实际工程进度/任务依赖、识别真正阻塞重大设计与可留工程实证项、检查文档引用/状态并经用户确认后收敛，不继续横向扩展专业资源或未来模块。

### 7. DD-09.5 前端工程闭环、装配及 DD01–09 联合执行（Proposed，2026-12-09）

基准 [035cc0b](https://github.com/LordVenatagon/dsh-worknerve/commit/035cc0b3e99ec41f41c4554858372f38442198eb)，已读 GOV-001/002/003、TRANSITION、AGENTS、PRODUCT-ROADMAP、FR、§22/1–6。接续用户要求继续详细设计，DD09.4 保留 Proposed；本轮整合运行生命周期、前后端调用及独立端到端证据，不变更已有领域契约，不提前设计完整任务工作台、系统级 Adapter、专业 Fork 或宿主改造，不扩大授权。设计对应 TD02/03/04/05/06/07/08 的部分证据。

#### 7.1 运行组合与生命周期

按 §13/22 原候选包及源码 DAG，业务内核由可信 backend composition 装配，宿主 client module 装配 presentation，Agent 会话由 DSH 原 owner 管理。下图为运行组合而非源码 import 图；模块不要求同一进程，物理拓扑依 DD01/02/§13 实证。

```mermaid
flowchart TD
 subgraph DSH[DSH native host]
 NAV[Navigation and resource UI]
 S[Session and Agent owner]
 CP[Native plugin composition]
 end
 subgraph P[Presentation]
 A[Atlas]
 B[Session business components]
 C[Integration and settings]
 V[ViewClient / Locator / interaction lifecycle]
 A --> V
 B --> V
 C --> V
 end
 CP --> A
 S --> B
 NAV --> C
 V <-->|typed view / command / receipt| G[Trusted host gateway]
 subgraph W[Independent WorkNerve core]
 CX[Business Context]
 PE[Perception]
 BI[Binding]
 AD[Adapter runtime]
 IN[Integration and Evolution]
 AU[Authorization]
 R[Reactive Kernel]
 DK[Data Kernel and Transaction / SQLite]
 CX --> R
 PE --> R
 BI --> DK
 AD --> DK
 IN --> DK
 AU --> DK
 DK --> R
 end
 G --> CX
 G --> PE
 G --> BI
 G --> IN
 G --> AU
 AD <-->|authorized source access| EXT[Enterprise sources and approved artifacts]
```

生命周期相互独立：业务运行时（宿主仍运行且许可及控制条件满足时持续）、surface mount（卸载释放自身订阅/资源，不停后台）、Agent session（原生宿主决定生命周期，关闭 UI 不自动执行或恢复 Agent）。未来深度融合专业 UI 不改变业务真源。参考 2026-12-09 官方 [React useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore) 稳定不可变快照和 disposer、[TanStack Query keys](https://tanstack.com/query/latest/docs/framework/react/guides/query-keys) / [cancellation](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation) 查询标识及 AbortSignal、[VS Code extension anatomy](https://code.visualstudio.com/api/get-started/extension-anatomy) activate/deactivate/disposables；沿 §22 固定 DSH HostObservable 源码。仅借鉴机制，普通请求缓存/取消不证明实时订阅、数据授权或服务端取消。无新增依赖。

启动依赖序：宿主兼容检查及可信 backend owner lease → 数据库打开/版本/迁移/恢复 → 授权、guard、身份核实与 operation journal → 必要派生索引及 view basis → 服务门面与合法实例独立 admission → 各 surface 查询。Adapter 初次外部同步不作为所有查询开放的 barrier；未获可证覆盖时明确 unknown，不伪造空数据；授权待核实的 partition 不交付，其他合法 partition 可以继续。数据库/迁移不安全、可信 caller 不可证明时相应数据面拒绝，不以旧缓存启动；宿主 slot 不兼容时不注册该 surface，独立已授权 backend 是否继续取决于实际宿主许可。宿主完整退出不承诺后台运行。停止顺序：关闭新 admission、失效受控 delivery，停止调度、取消/记录在途外部操作、排空可完成短事务/保留未知回执、释放订阅及组件注册、关闭 owner/DB；超时恢复通过 DD01/05/08 journal，禁止盲重放外部副作用。所有 worker/owner lease、migration/fence 恢复复用 DD01/02，不新增 lifecycle authority。

候选私有 runtime diagnostics（非公开 API）：runtime=starting/available/blocked/stopping；每 instance/capability 使用原 owner 健康及 coverage；每 view 使用 §22/2 ClientViewState；业务状态仍来自来源。组合 health 为只读诊断，不新增可写全局状态机。进程重启时 view generation 全部失效；恢复的事实不自动生成实时 occurrence。若断线无法证明当前授权即清除；若仍可证且策略许可才显示明确 stale。真实宿主长驻、两个 owner 并发打开同一数据库、故障注入及 shutdown 需要实证。

#### 7.2 前后端联合执行与一致性

```mermaid
sequenceDiagram
 participant S as Source
 participant A as Adapter runtime
 participant T as Trusted transaction
 participant R as Reactive kernel
 participant V as Context and Perception
 participant C as Scoped ViewClient
 participant U as Atlas or session UI
 S-->>A: Authorized source change
 A->>T: Candidate + basis and C08 fence
 T->>T: Validate and atomically commit facts/checkpoint/receipt
 T-->>R: Committed affected keys
 R->>V: Recompute actual dependencies, publish coherent authorized basis
 V-->>C: Valid delta or invalidation
 C->>C: Check generation, scope, base revision and current guard
 C-->>U: Publish atomic view, affected selectors only
 alt explicit user action
 U->>C: Typed command with stable requestId
 C->>V: Trusted owner dispatch via gateway
 V-->>C: Committed receipt or current operation reference
 else gap or current permission unknown
 C->>C: Invalidate / clear as required
 C->>V: Fresh authorized snapshot
 end
```

所有视图消费复用 DD04/06 与 §22/2：scope key 不只是 entity id，包含可信主体、授权范围、purpose/destination、查询 fingerprint、必要版本；mount generation 与后端 fence 不同。500 行单一改期只更新实际受影响对象及依赖（不能强行限制为一行）；同一次 view 原子发布，selector 优化不得暴露半状态。保留摄像机/选择/滚动合法位置，不重新 mount 全场景，不把 UI render 当业务事件。Atlas、会话均可独立订阅；同一 occurrence 可多处呈现但 seen receipt 唯一且必须显式触发，独立风险不清除。UI command 不直写 DB 或预测正式完成；profile/approval 按 §22/6 exact preview 与 CAS，timeout 先查同 requestId receipt，accepted != completed。Scope 切换取消旧查询和在途渲染，迟到结果即使 revision 大也拒绝。禁止把 React Query cancellation 或前端清理视为服务器授权校验；真实 delivery fence 仍在 DD02/04/07。

#### 7.2.1 Host Bridge / Context / Presentation 联合交付收敛（2026-12-09；Proposed）

基准 `f9eee46871cc6c4f2f9776f113eab98a926607da`；接续 §16.3 可靠消费，复核 DD02/04/07/09、J03 §6.5.4、J06 F1–F5、GOV002/003、CTX/PER/C08/FR/P2/EP。目标不是增加一套 RPC 或前端数据框架，而是确定 M1/M2 共用的最小跨进程、授权读取与原生交付切片。具体私有 envelope/函数命名由工程落实；不修改 rc.2/SDK ABI、不重新开启 T04、不变更产品范围、P2、工程授权。整体已纳入 J06 F2/F3 基线，实际交付仍待实证。

**A. 运行分工与选择。** DSH Cordis/native bridge 持有真实 caller/session、route/retention、host supervisor 与实际 sink 的本地入口；WorkNerve trusted core 持有事实、权限判定、持久 fence/receipt、业务投影与调度。优先原生 fork inherited IPC + 白名单类型化请求/响应/订阅控制，Effect Scope/Queue 管 core 侧生命周期、有界并发、取消与等待；不额外引入 Effect RPC/Cluster、gRPC、独立 WebSocket 服务或通用 event bus。宿主到浏览器沿实际 DSH native transport/slots，不能把 fork IPC 当浏览器协议。Node [child_process](https://nodejs.org/api/child_process.html#subprocesssendmessage-sendhandle-options-callback) 的 send/backlog 与 callback 是运输机制，不证明业务提交或 host acceptance（本轮公开查到 Node24/25 文档，目标 Node26 精确 API 待 Host Lab 核验）。真实 DSH 若不支持候选链路，比较现有 J02 可信进程内备选，不用开放本地端口绕开身份与权限。所有语义、资源/权限边界保持，即使换 transport 也不新建第二领域 API。

| 消费类型 | 最小默认机制 | 不能推导的事实 |
| --- | --- | --- |
| 固定授权查询 / UI 订阅 | 先证有界 invalidation + fresh authorized Snapshot；同 stream 的 Delta 仅在 C08 连续、基准、原子更新与恢复实证后使用；无 push 时合法有界 polling/明确质量 | 收到唤醒不是正式事件、缺更新不是删除、snapshot 不是 seen |
| 命令 / 安装确认 / seen | 原 owner 的 stable requestId、exact digest 和 durable receipt；超时查询原操作，未知不盲重试；有副作用的命令不因断线自动重发 | IPC send callback、取消、UI 成功动画不是业务 commit |
| Agent 显式 Context（D1） | 获准原生工具调用，针对可信会话及用途生成最小必要结果，在实际 tool result / retention sink 验证准入 | Native tool 注册成功或 result 返回不证明隔离、模型已读或历史可召回 |
| Agent 自然边界（D2/D3） | 保留候选；只在实际宿主 hook、目标/保留和共同排序可证时启用；不得启动空闲模型 | dirty/hint acceptance 不证明全部事实已交付 |
| Agent 活动 / PER 正式事件 | 可信 durable observation/occurrence/consumer progress 沿 DD07/DD03/DD06；UI 可丢帧，但不得丢 backend 义务 | UI subscription、接收/绘制或普通 ack 不是正式事件/已读/外发回执 |

连接建立由实际 supervisor 确定进程实例及 inherited channel；握手核对版本、能力、incarnation、最大消息/在途/并发/订阅及兼容性；不接受浏览器/Adapter 自报 principal、任意 SQL 或任意 method。correlationId 只关联本次传输；command requestId 与 exact digest 是业务幂等，stream incarnation/revision 是获准 view 连续性，各不替代。消息收发双方限制字节与队列；send=false/队列超限停止继续排入 bulk，合并同合法 scope 的 invalidation，取消过时 query，丢失连续性则明确 reset/重取；不静默丢 command receipt、正式 occurrence 或撤权。不能确保控制信息优先或在实际 sink fail closed 时，关闭相应连接/交付并进入 H2 blocked；仅设置队列优先级并不证明跨进程共同排序。重连建立新 incarnation，拒绝所有旧响应/回调，查询命令回执和重取基线，绝不重放未知副作用。

**B. UI 读模型与净收益。** §22.2 ViewClient/immutable ViewStore 是唯一 presentation 授权 view 适配边界；初始使用 React [useSyncExternalStore](https://react.dev/reference/react/useSyncExternalStore) 的稳定 cached snapshot、subscribe/dispose，局部 hooks/selector 与共享原子 view commit；不默认叠加 Redux/Zustand/TanStack DB 或将所有 view 复制进 TanStack Query。TanStack Query [cancellation](https://tanstack.com/query/latest/docs/framework/react/guides/query-cancellation) 和 query-key/refetch/cache 有实际复用价值，但普通取消可能恢复之前的状态，不能作为撤权清除机制。若确有独立非权威查询（例如获准的制品目录/诊断元数据）并实测有净收益，才采用 Query、强制当前授权 key/expiry/clear；不成为 M1/M2 前置。宿主 React 与实际客户端 transport、renderer/Motion 仍由 H5/Render Lab 验证，保持 DOM/SVG 与 PixiJS 对等候选，不因简化 store 降低 P2。表单、手势、镜头与动画保持本地，业务结论/资格来自 owner。没有第二客户端 canonical DB、通用同步框架或统一所有状态的 store。

工作台订阅以已获准 query/scope/destination 为 key。open 时先登记 wake/dependency、读取一致 snapshot/head、复查 head 与 fence，再交付；变化只提示已授权 view 的失效，隐藏变更不发可推断计数/空通知/公共 revision；客户端仅对当前连接/请求 generation 应用获准完整 snapshot，并按稳定 ID + view 内容/版本复用未变化 slice；刷新保持镜头/合法选中，不能每次整体重挂载。若仅收到 invalidation 而尚未取到新数据，旧数据只有在许可及明确时效策略仍可证时才可标 stale；许可未知或已撤销立即清空视图、派生索引、浮层、选择和在途渲染。实时提醒不从 snapshot 差异反推：PER 持久 intent/eligibility/occurrence 与合法事件交付独立，初次/重连/过时历史不触发实时动效；同事件在多 surface 展示仍用同一正式身份，显式 seen 调 owner。若实际通道只能取 baseline 无法证明实时交付，仍保留合法当前观察/历史，但实时验收保持未通过。snapshot path 性能不达 P2 时先定位 query/selector/渲染，再有界验证 C08 Delta，不预建第二生产方案。

**C. 不可逆交付与撤权。** 复用 J03 §6.5.4：核心准备结果及 fence 不代表实际交付授权。以下图中分隔线是实际控制边界而非新模块。
 
```mermaid
sequenceDiagram
 participant U as Atlas or native DSH tool
 participant H as Host Bridge actual sink
 participant W as WorkNerve trusted core
 U->>H: Allowed typed query / native invocation
 H->>W: Verified caller scope and destination
 W->>W: Authorize and capture compatible basis
 W-->>H: Prepared scoped result / matching basis
 alt Known invalidation before actual sink
  H->>H: Close admission / invalidate queued results
  H-->>U: No old payload / safe unavailable
 else Proven current ordered sink admission
  H->>H: Check actual route retention and applicable fence
  H-->>U: Authorized acceptance
  H-->>W: Matching acceptance evidence if supported
 else Ordering or destination unproven
  H-->>U: Block affected sensitive route
 end
```

跨进程所有相关 invalidation 与实际不可逆 sink 的顺序必须可证明，不能把仅 core 复验、短 TTL、IPC token、客户端清理或人工确认当证明。沿 H2 记录 known-at / gate-close / durable revoke ACK / actual acceptance；能够由原生受控边界共同排序才允许相应敏感路径。若 revoke 先线性化则旧准备结果不得进入 sink；若实际合法 acceptance 在先，则记录已交付，不能承诺撤回宿主历史/浏览器已有内容。若失效发生在 core、host 不知且仍可能交付，便不能声称 fail closed；阻断对应路径，不扩大权限；D1 自身也需证据，不能证则仅保留已验证合法人类视图或无该能力。普通 UI 清除与撤权前合法披露是不同验收。Effect cancellation、native transport receipt、Context hint receipt、PER seen 与 DB durable receipt 分开。

**D. 合流实现与验收（复用 J03 XCON、J05、H1/H2/H5/DP02/DP04，无新增门槛）。** M1 合成骨架只验证 typed facade、模拟 caller/destination、scope/connection generation、bounded queue、取消/卸载和独立 fixture；M2 接 R-101：500 需求中改期、失败/恢复，用户 A 当前业务视图与 Agent D1 可独立读取，同一合法事件显式 seen，不向用户 B 暴露隐藏信息。真实宿主工作包须以批准的目标 release 验证 native slot、真实 caller、真实 tool result 与 model/history route、actual sink 竞态及资源，不能用 stub acceptance 代替。关键故障：① register 与 snapshot 间提交不漏；② 同 scope 旧 generation/旧 incarnation 晚到拒绝；③ overflow/reset 后完整获准 baseline，隐藏变化无对外 oracle；④ command commit 后丢响应仅同 digest 查 receipt，不重复副作用；⑤ prepared→queued→actual sink 间撤权，逐 barrier 证明先后；⑥ 已合法送达后撤权清空受控 view，不宣称召回；⑦ 失败/恢复合并当前状态仍保留正式 occurrence，reload 不重放；⑧ 卸载 UI 不关闭 core，重启 core 不复用旧授权、不唤醒 Agent。使用固定独立预期、真实版本/环境、实际 trace 与 P2 交互对照，未证的敏感路由保持 blocked。H1/H2/H5 与 #10 原独立轨不变。没有真实 DSH/Node26/浏览器、并发/安全/性能实测或独立 Agent，本节是静态 Proposed；不安装依赖、不建任务、不修改协议/实现。下一步集中核对 §12/J06 技术决策、H/DP 依赖和 M0/M1 首个骨架包的明确交接，不再开新 DD。

#### 7.3 联合纵向验收（不是新 FR）

复用 FIRST-RELEASE-GATES 组合 R-101 oracle 和原 DD/ED/PER/CTX/EP/P2。固定合成场景：U 已批准需求与 GitLab，Jenkins 初始不可用；工作台仍加载获准需求，部署覆盖 unknown；R-101 上线计划12-18→12-20，原计划不改，事件时刻与计划日期分离，500行中仅实际依赖重算，保持镜头，实时资格满足才出现原位动效。打开 R-101 当前 DSH 会话只导航、独立授权上下文；切换工作目标不改变历史归因。Jenkins 恢复后重建 baseline，不补发历史；若之后发生真实失败且满足个人策略，按影响时间提醒。用户明确查看事件只一次 seen，风险仍存在；个人策略调整通过预览/确认生效。已知 ACL 撤销时工作台、会话、模型待交付及在途结果均 fail closed，不能以 stale 显示旧内容；恢复授权重新合法 baseline，不重放提醒。模拟知识规则错误时 guard 局部隔离，核实、独立验证、精确批准新制品、运行纠偏回执之后才宣称对应实例修复；不伪造业务退回/完成。

测试证据建议仍挂原任务：
- DD01–05：独立原始输入/期望，提交/checkpoint 原子性、重复/乱序/重启、错误语义、权限负例与 view gap；沿 FR01–04/08/09/11，现有 #8/#10–14 等按实际任务范围。
- DD06/09：固定 oracle 的实时/历史/终态、相关性、seen、独立风险，真实浏览器/Windows 触控板、原 P2 动效/抽屉/缩放/返回及 500 行/资源回归；沿 #17–20、FR13，原阈值不改。首次 baseline 不出现实时提示；重复 mount/unmount 后 listener/worker/timer 数恢复，运行时独立。
- DD07/09：同名 session 真实稳定 ID、双向定位、UI/model/history 隔离、scope 切换、native confirmation、close/resume 无隐式执行；沿 #24–26、FR10；真实 DSH 支持版本和 Web/Desktop trace 是必要证据，harness 不替代。
- DD08/09：已批准制品复用、未知平台独立 blind validation、确认对象变更、失败恢复/修正、反馈目的地；沿 #10–14、FR05–07/08/12，#29 独立验收环境建设按其授权；不可访问真实企业或修改生产。
- 每次运行输出 base/implementation SHA、实际环境和宿主/依赖版本、独立 fixture/oracle 版本、步骤和预期、结果、失败及安全清理证据，引用原 FR/P2/EP。组件截图、通过数量、mock、静态图不能单独证明权限/宿主/可靠性。

#### 7.4 实际代码承接与剩余收敛

当前 main 035cc0b 真实目录 src/sim03、src/sim04、tests/sim03、tests/sim04；package.json Node ^24.16.0 / TypeScript / Ajv、现有 node:test/typecheck，不存在正式 packages/presentation 或 DSH plugin。历史快照的任务状态以 §13.6.7.5.2 最新登记和实际 Issue 为准（#17–20/#24–26 已取消；#21、#27 为 open PR，#29 开放环境任务）；不由 open 状态推断授权或完成度。按 GOV-003 采用目标结构优先，不以模拟目录限制正式结构，也不授权直接重写：先识别已有可复用能力和独立验收；按经确认的目标包、可信 composition 及最小真实纵向路径规划迁移/并存，保留已验收切片和独立 oracle，避免双写权威。工程授权、PR 和实际交付仍以原任务为准，不创建新任务。

剩余重大验证分支：实际 DSH 支持版本/native slot/可信身份/确认/UI-only 与历史隔离；不满足时优先原生安全替代入口，必要时按 GOV-003 提交宿主装配 ADR，不能默许权限降低。SQLite/Node/驱动安全版本、事务与当前 fence 同 owner、资源预算若实证不满足则复审可信运行拓扑；不能默认拆 DB writer 失去撤权时序。SDK 制品隔离/凭据、实际浏览器与独立验证能力不足时对应受影响任务不得 Ready。正式软件包迁移、真实宿主和工程切片的授权/依赖须由 DD01–09 联合交接确认，保留原 FR/P2/EP。未来专业应用和宿主级深度改造仍按 §5.6–5.7 Open，不阻断当前优先切片但不虚报技术设计完成。

本轮仅静态 Proposed DD09.5；未运行代码、真实宿主/浏览器/企业、独立 Agent、Mermaid 渲染，未授予工程任务。下一轮集中 DD01–09 结构/共享契约/迁移顺序/独立验收及 TD01–08 逐项证据审查，确认真正阻塞设计和可留工程实证项；不继续无边界细化或宣告 Theory Complete。
