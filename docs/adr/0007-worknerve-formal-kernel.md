# ADR 0007 · WorkNerve 四公理形式化参考内核（暂行可修订基准）

**状态：Proposed / Living Draft（2026-12-29 维护者同意暂行归档；本文件明确定位为「可随时修改与演进的指导性内核草案」，非不可变冻结契约；仅归档顶层抽象模型与安全边界，不构成当前工程实施授权，不替代或削弱 Connected Perception、FR-01–13、原 P2 验收门槛或已生效的 ADR 0001–0006）。**

> **可修订与演进声明（Revisability Notice）**  
> 本 ADR 沉淀的是经过多轮对抗推演收敛出的「最小核心抽象骨架」，用于指导 WorkNerve 长期演进时的概念一致性与安全不变量，**并非一锤定音的永久冻结规范**。后续在真实工程落地、产品体验迭代或新业务场景实证中，如发现任一公理、原语边界或工程映射需要调整、简化或重构，均可在维护者确认下直接修订本文件或按 [GOV-001 §4.1](../DEVELOPMENT-GOVERNANCE.md#41-工程反向反馈与分级设计变更gov-001) 以新 ADR 替代，不形成教条束缚。

---

## 1. 背景、职责边界与已否决方案

在企业级 Adapter（[ADR-0005](0005-enterprise-adapter-foundation-and-workshop.md)）、系统级 Adapter（[ADR-0006](0006-system-level-adapter.md)）与分层工作台（[ADR-0004](0004-layered-workbench-architecture.md)）逐步成形后，需要一个极简、自洽的顶层概念内核来统领「业务真相、权限边界、会话上下文注入、风险漂移感知与执行互锁」，防止各模块各自生长出冲突模型。

### 1.1 系统职责三分界（生物体隐喻）

```mermaid
flowchart LR
  DSH["宿主 Harness (DSH)<br/>大脑 / 皮层<br/>规划 · 编码 · 原生会话与历史"]
  WN["WorkNerve Core (本内核)<br/>本体感觉与痛觉反射底座<br/>Space · Delta · Fact · Principal<br/>纯视图 · 非阻塞反射 · 写入硬闸门"]
  SW["多会话横向协同 (如 Swarm)<br/>独立可组合插件 / 项目<br/>任务看板 · 卡片认领 · 会话交接"]

  DSH <-->|"原生会话挂载 / 上下文帧注入 / 写入缝隙拦截"| WN
  DSH <-->|"按需组合, 不耦合 WorkNerve 内核"| SW
```

- **Host Harness（DSH）**：负责规划、推理、编码执行与原生会话/对话历史管理；WorkNerve **不另造平行聊天历史库**，不与 DSH 争夺执行控制权。
- **WorkNerve Core**：专职 **`Human / Session ↔ Business Reality`** 的纵向本体感觉与安全互锁（权威真相、权限边界、漂移/风险痛觉反射、写入缝隙闸门）。
- **多会话横向协作（Swarm 类能力）**：多会话任务看板、卡片认领与跨工作区调度属于**外部可组合能力**，明确留在 WorkNerve Core 之外，保持核心项目边界干净。

### 1.2 明确否决的候选架构（防止后续重复踩坑）

| 被否决方案 | 否决原因 |
| :--- | :--- |
| **同质单父 `WorkScope` 递归树 + 跨工作区协调子 Agent** | 导致多父归属悖论（如「支付系统」被迫嵌套在单条需求 `REQ-501` 下），且直接违背 DSH `1 session = 1 workspaceId` 约束。 |
| **`Work × Space × Phase` 瀑布式阶段驱动工作流引擎** | 将 WorkNerve 变成僵化流程表单工具，与 DSH Agent 争夺执行控制权；`Phase` 应降级为基于事实日志的只读治理投影。 |
| **以作者自报 `occ_hlc` 作为安全权限折叠顺序** | 数学上无法阻止被撤权主体在撤权后伪造低时间戳数据包「回到过去」篡改历史或转授同伙（已由反例实证）。 |

---

## 2. 四大核心公理原语（Formal Kernel v1.1）

内核将全部业务与安全状态归约为 **4 个正交原语**，任何高层视图、反射信号或门控判定都必须是事实日志的确定性纯函数：

### 2.1 `Space`（$S$）：持久拓扑、契约半格与运行依赖

- **权威拓扑图 $E_{\text{auth}}$**：
  - 始终保持**有向无环图（DAG）**且所有非根空间均从根空间 `s_root` 可达；成环加边与断根删边一律作为无害 no-op 处理以保持拓扑不变量。
  - **有效契约采用带来源标签的半格 $\mathcal{P}(S \times \text{Atom})$**：空间 $s$ 继承所有祖先 $s_0 \in \text{Anc}^*(s)$ 的契约原子 `(s_0, atom)`。菱形 DAG 下，分支 A 对 `(s_a, \phi)` 的 `Break-Glass` 绝不会误伤独立分支 R 的 `(s_r, \phi)`。
  - **防单边剥离祖先管辖**：执行 `RemoveAuthEdge(u, v)` 时，受影响的 $v$ 及其全部后代所**失去的每一个祖先空间 $s_0$**（无论 $s_0$ 当前是否已配置契约原子），都必须由具备 $s_0$ 祖先或直接权限的人类联签覆盖；边移除后同步执行级联子授权永久清理。
- **运行依赖图 $E_{\text{run}}$**：
  - 允许存在环路与正/负影响边（`+1` 漂移传播 / `-1` 负抑制）。
  - 在先完成基础事实的因果抵消（`CausalNegation`）后，对有限集合 $S$ 运行 **Van Gelder 三值交替不动点**：保证在 $\le |S|+1$ 轮内收敛到唯一解（`True` / `False` / `Ambiguous`），未解负环一律映射为 `Ambiguous → Drifted`（fail-closed）。

### 2.2 `Delta`（$D$）：因果意图、风险扰动与单调 Epoch

- `Delta` 表达一次绑定在具体 `Space` 上的变更意图或风险扰动（需求单/Jira/GitLab Issue 只是其一种来源包装）。
- 生命周期原语：`OpenDelta`、`SplitLowerDelta`（仅允许向可达子空间下拆）、`AbandonDelta`、`SupersedeDelta`、`ReopenDelta`。
- **单调 Epoch 防重放**：关闭后重开必须显式声明 `expectedEpoch === epoch + 1`；废弃但已合并遗留的代码形成 `OrphanedResidue` 债务，阻断后续重叠写入，直至显式处置。
- **`Phase` 仅作只读视图投影**：阶段状态由既有 `Fact` 与 `Delta` 派生，绝不反向阻塞合法事实记录。

### 2.3 `Fact`（$F$）：仅追加双时态日志与三时钟严格解耦

所有物理观测、契约/拓扑/权限变更、因果抵消、适配器水位线与人工闸门审批均统一为仅追加的不可变 `Fact`，并严格隔离三种时钟语义：

1. **见证提交序 `commit_seq`（唯一权威折叠序）**：
   - 全局折叠全序定义为 $\kappa = (\text{commit\_seq}, \text{author}, \text{id})$。
   - 同一 `commit_seq` 槽位若出现不同规范摘要的冲突载荷，无论到达顺序如何，双边隔离拒收（fail-closed）；格式非法信封在进入槽位登记前即被丢弃，防止垃圾包污染合法槽位。
2. **业务域时间 `occ_hlc`（纯双时态业务元数据）**：
   - 仅表达业务发生时间，**不参与跨主体权限先后裁决**。
   - 沿 `commit_seq` 对每个作者执行**前向流完整性校验**：`author_seq` 从 `1` 严格连续递增、`occ_hlc` 非递减、`(author, id)` 在该作者流内不重复；一旦违例，**仅从违例点起前向熔断该作者链，绝不回溯抹除已提交的历史事实**。
3. **视图评估时钟 `evalTimeMs`（纯 View 层参数）**：
   - **严禁进入 Fold 准入逻辑**。`Watermark` 在 Fold 中仅按日志内在条件准入（合法 `Space`、合法 `adapter`、有限数值 `observedMs`）并保留全部已准入水位；仅在 View 层计算 `wm = max { t <= evalTimeMs }` 判定 TTL 新鲜度，确保已提交状态 100% 独立于副本本地评估时钟。

### 2.4 `Principal`（$P = P_{\text{human}} \sqcup P_{\text{agent}} \sqcup P_{\text{adapter}}$）：角色隔离与权限存活

- **三类互斥主体**：
  - `human`：唯一拥有 `Space` 所有权、`Break-Glass` 豁免、风险关闭与 `GateApprove` 权。
  - `agent`：仅持有衰减委托，**零提权**：严禁被准入任何拓扑/权限/契约/风险豁免/水位线/闸门审批类 `Fact`。
  - `adapter`：仅负责上报客观物理事实（`PhysicalViolation`、`Watermark`），不参与人类决策与豁免。
- **最小不动点扎根与级联清理**：
  - 所有权由内部私有哨兵 `Symbol('ROOT_ROLE')`（与任何字符串主体 ID 命名空间完全隔离）出发求最小不动点，任何无根互授环自动失活。
  - `RevokeOwner`、`TransferRootOwner`、`RemoveAuthEdge` 均立即执行**级联子授权永久清理**，杜绝「撤权再授」或「断边重连」复活旧子授权；`s_root` 始终至少保留 1 名人类 Owner，防止管理锁死。
- **持续性权限 vs 历史已提交事实**：
  - **持续性未来能力**（`BreakGlass`、`Delegate`、未执行的 `GateApprove`）：必须在 $[\kappa(f), \kappa_{\max}]$ 全区间保持授权人连续存活（`GateApprove` 同时要求目标 `Delta` 处于原 `epoch` 且连续保持 `open`），一旦中途撤权立即永久失效，即使后续重新授权也不复活。
  - **历史已提交事实**（`AddSpace`、`AddContractAtom`、`AbandonDelta`、`CausalNegation` 等）：在 `commit_seq` 当下具备合法权限即封存生效；撤权后新提交的动作因 `commit_seq` 晚于撤权而直接被准入拒绝，避免 Fold 与 View 状态撕裂。

---

## 3. 纯视图、反射与执行闸门

### 3.1 MECE 四态认知划分（严格优先级）

对任意空间 $s \in S$，其认知状态按以下互斥完备优先级唯一确定：

$$\text{Blind} \;>\; \text{Drifted} \;>\; \text{Unknown} \;>\; \text{Clean}$$

1. **`Blind`**：$s$ 不在当前观察作用域内（`!inScope`）。
2. **`Drifted`**：Van Gelder 评估为 `True` 或 `Ambiguous`（已知违规或未解负环；**水位过期绝不能把 `Drifted` 掩盖降级为 `Unknown`**）。
3. **`Unknown`**：无有效新鲜水位线（无水位、仅存在 `t > evalTimeMs` 的未来水位、`evalTimeMs - wm > ttl`，或高敏空间配置 `ttl === 0` 禁用离线新鲜度）。
4. **`Clean`**：在作用域内、无漂移且水位在有效 TTL 内。

### 3.2 `Reflex` 与 `Gate / Interlock`

- **`Reflex`（非阻塞反射）**：将状态变化、上下文帧与漂移痛觉推送给 DSH 原生会话与工作台 UI，不阻塞用户阅读与探索。
- **`Gate / Interlock`（阻塞式写入互锁）**：挂接在真实写入缝隙（受控代码推送、环境变更、发布流等），强制校验 `(space, deltaId, epoch, actionHash)` 与执行态：
  - 工程风险闸门允许人类 Owner 显式 `Break-Glass` 放行并自动生成债务 `Delta`；
  - 权限校验、撤权状态、`Blind`/`Drifted`、要求新鲜度时的 `Unknown` 以及受控外部写入一律 **Fail-Closed**。

---

## 4. 工程落地必须守住的 3 项外部前提（超出抽象内核边界）

参考内核刻意保持最小化，以下 3 项被明确划为**内核外部的工程层前提假设**，后续写入正式工程代码时必须补齐并纳入双门禁实测：

1. **见证序与身份验签层**：内核假定输入事实的 `commit_seq` 由权威见证单调分配、`author` 与 `coSigners` 身份已经密码学/宿主可信通道核验。单机本地阶段可由 SQLite 串行事务自增序列天然充当权威见证；未来若扩展多端协作同步，须接入中心见证或共识定序。
2. **Per-Space Adapter 作用域 ACL**：参考模型中暂未按空间细化适配器白名单（所有 `adapter` 主体均可上报观测）；工程落地时必须将每个 Adapter 实例严格绑定至其授权管辖的 `Space` 集合，防止 A 系统适配器误报或污染 B 系统状态。
3. **从抽象原语到产品实现的忠实映射**：`Space`/`Delta`/`Fact`/`Principal` 落入 SQLite Schema、企业级/系统级 Adapter 运行时、DSH 原生会话与工作台 UI 时，仍须遵守 `AGENTS.md` 双门禁与真实宿主验证，避免抽象正确而实现偏移。

---

## 5. 验证方法、诚实边界与可复现证据

本草案对应一份独立的纯函数 JS 可执行参考模型与属性检验脚本（验证阶段仅存于会话隔离 `scratch/`，不污染产品源码），采用**可执行模型检验 + 多轮独立对抗审计**验证：

- **验证结果（2026-12-29 实跑）**：
  - **28 项定向对抗回归**：`28/28 PASS`（覆盖菱形 DAG 来源半格、成环/断根 no-op、撤权再授防僵尸 `BreakGlass`、无原子祖先剥离防线、跨 epoch 门控防重放、$E_{\text{run}}$ 幽灵漂移消除与负环终止、Agent 全种类零提权、MECE 优先级、`TTL=0` 离线禁用、跨空间门控、后撤权回写与同伙转授、槽位歧义隔离、前向作者链止损、`Watermark` Fold/View 时钟分离、`ROOT_ROLE` 私有哨兵防碰撞、非 JSON 规范摘要单射性等）；
  - **双副本随机属性检验**：`10,000` 条随机对抗迹、`205,929` 条对抗事实、`55` 次门控执行、9 项核心不变量（含任意投递乱序下的双副本强最终一致与 `evalTimeMs` 视图时钟不变性）**`0` 违例**；
  - **独立对抗终审**：通过 Swarm 独立只读审计员 `kernel-auditor` 二轮核查（首轮捕获 CE-1/2/3，修复并补齐回归后二轮确认 **`VERIFIED SOUND — 0 COUNTEREXAMPLES`**）。
- **诚实边界声明**：上述验证属于**可执行模型检验与对抗审查**，**并非** Coq / Lean 机械化形式定理证明，也不是无限状态空间的穷举验证；其证明本抽象内核在当前设计空间内结构干净、无已知逻辑反例，足以作为可演进的工程指导基准。

---

## 6. 与既有规范的关系及演进路径

- **兼容与承接**：本 ADR 为 [ADR-0004](0004-layered-workbench-architecture.md)（工作台分层）、[ADR-0005](0005-enterprise-adapter-foundation-and-workshop.md)（企业级 Adapter）与 [ADR-0006](0006-system-level-adapter.md)（系统级 Adapter）提供统一的上位形式化概念底盘，**不破坏或废止三者的现行契约与工程进度**。
- **修订与回退**：本文为纯架构文档，零代码侵入。任何时候均可按实践反馈直接编辑演进或由新 ADR 替代，无需代码回退。
