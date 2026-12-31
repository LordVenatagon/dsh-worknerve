# ADR 0008 · WorkNerve 架构重构基线、技术选型与 22 项问题全量清零契约（v2.0 终审定案）

**状态：Accepted / Finalized Alignment（2026-12-30 维护者完成两轮 6 视角独立红队审查并拍板 5 项关键产品决策 A1–A5 后正式定案；本文件为 `Layer 0 → Layer 4` 严格因果依赖重构的唯一活基线文档；只读基准目录 `baseline/`、`reference/` 与历史归档字节保持原样不改）。**

---

## 1. 背景与客观事实依据

基于 2026-12-29 桌面版 DSH 真机实测（含 `session-c858bae5-3de1-4d4c-9bb5-eb50737c053d`）、全仓代码结构审计与两轮 6 视角独立红队审查（`arch-redteam` / `host-reality-redteam` / `product-loop-redteam` / `data-semantics-redteam` / `enterprise-ops-redteam` / `cognitive-visual-redteam`），基线提交 `1e8f480` 存在 **22 项可验证的结构问题** 及 **18 项深层工程/宿主/数据/运维/视觉隐患**：

1. **巨石膨胀与多代堆叠**：全仓 `packages/` 膨胀至 **129,692 行 TS / 282 文件**（`native.ts` 5,195 行、`runtime-host.ts` 4,909 行、`workshop-tools.ts` 4,073 行、`cdp-explorer.ts` 3,432 行、`ask-map-analyzer.ts` 2,071 行、`floatStyles.ts` 1,791 行），4 代遗产焊死在同包内。
2. **契约撕裂与宿主假设失真**：认证拆成 4 套引擎 + 3 套表单 + 4 份冲突 `authMode` 白名单；同时实查已安装桌面版 DSH 发现宿主实际运行 **Electron 内置 Node 24.22.3 + React 19.3.1**、`ctx.agentLoop` 无钩子（痛觉须走 Cordis `tools/pre|post-execute`）、`ctx.mcpManager` 无 `callTool`、`ctx.systemPrompt.context()` 任何易变字段都会永久追加 `<system-reminder>` 打穿缓存。
3. **数据/时间/运维暗雷**：现存代码存在 M:N 被压成 1:1、同名/个人邮箱身份误合并、Bot 变真人、纯日期硬拼 `T09:00Z`、调休补班+封网冲突、门户改版返回空数组触发 `pruneSourceEntities` 清空全员看板、`listFacts` 静默截断 10,000 条、50 人无抖动同步惊群。
4. **元病根（`#22` Goodhart 定律）**：纸面打分审计与局部单测全绿，但从未以真实打包产物 `dist/dsh/client.js + host.js` 跑零 Mock 黑盒链路与 100+ 节点规模压测。

---

## 2. 维护者已拍板的 5 项产品与边界决策（A1–A5）

| 编号 | 决策主题 | 维护者最终拍板（零返工冻结） |
|---|---|---|
| **A1** | 底部常驻胶囊视觉形态 | **坚持低透明毛玻璃全宽常驻条**，通过画布底部加大安全留白区（≥96px）与对比度微调尽量避开叠字。 |
| **A2** | 最深层「纵向时间线」展开方式 | **直接整屏切换为纵向时间线专注阅读**（暂时遮住全局水平日历，顶部保留极简返回路径，点返回丝滑退回上一层水平时间轴原位置）。 |
| **A3** | 企业配置的多团队叠加范围 | **先做单企业槽位极简版**（企业配置 + 个人层），避免过早复杂化；未来确需跨双团队时再做数据迁移。 |
| **A4** | 跨源状态冲突展示裁决 | **底层企业原始事实与权威来源原样保留不篡改；展示进度可由客观代码/构建事实自动往前推**，并在悬浮详情与证据中显式注明「门户尚未更新」（同时保留可静音的跨源分歧提示）。 |
| **A5** | 底部胶囊与 DSH 左侧原生会话栏关系 | **默认使用不进左侧栏的临时原生会话**，仅当用户显式点击「转入 DSH 原生会话 ↗」深入写代码/多轮讨论时，才晋升显示在 DSH 左侧原生会话列表。 |

**已确认的全局取舍边界**：
- **历史兼容解绑**：新主线运行包剥离旧 R-101 面板回退，旧 Atlas 4.5.6 固定像素坐标测试退出主门禁；`baseline/`、`reference/`、`verification/legacy/` 只读原件不动。
- **重型安全暂缓**：大建设期暂不做重型安全工程（Prompt Injection 重隔离、签名打包审批、沙箱热加载等），仅守基本底线（凭据不进 Git/共享配置），并作为体验可靠性项封堵「工具失败后 Agent 翻查宿主源码 2 分钟」。
- **开源连接器优先级**：SDK 严守纯契约零实现；采集按 **T1 本机已有能力优先（`git`/`gh`/`glab` CLI；已有 MCP 留给原生 Agent 对话调用）→ T2 极薄独立公共插件 → T3 自建黑盒门户** 分级。

---

## 3. 核心技术架构与 6 视角红队硬修正汇总

1. **整体拓扑（形态 2 · MCP-First 极薄事实内核）**：内核代码严格解耦 DSH 宿主 API，现阶段零运维内嵌于 DSH 运行，未来可无痛套壳升级为独立 Daemon；对 Agent 只暴露 4–5 个原子原生 Tool，彻底砍掉 `ask-map-analyzer`（2,071 行）与 `copilot-session-bridge`（853 行）。新路由挂载在隔离命名空间 **`/__worknerve/v2/*`**，Layer 4 一次性原子切换并整片删旧。
2. **宿主运行时真实契约（Node 24.22.3 + React 19.3.1）**：
   - `node:sqlite` 与构建目标钉死 **Node 24.22.3** 兼容；砍掉仅包 27 行 `AbortController` 的 `effect@4.2.0` 与手写 SHA-256（改 `node:crypto`）。
   - `esbuild` 客户端构建必须同时 `external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime']` + 生产 `jsx: 'automatic'`（严禁 `jsx-dev-runtime`）并补 `const exports = module.exports`；UI 原语必须兼容 React 19，Portal 挂载到 `anchorRef.current.ownerDocument.body` 防 iframe 裁切。
   - **唯一 Windows 静默子进程执行器**：统一设 `windowsHide: true`、`stdin: 'ignore'`、`GIT_TERMINAL_PROMPT=0`、`GCM_INTERACTIVE=never`、`GH_PROMPT_DISABLED=1`、`GLAB_CHECK_UPDATE=0`、`GIT_ASKPASS=""`、`SSH_ASKPASS_REQUIRE=never`、`taskkill /T /F` 进程树强杀，仅调用 `process.execPath` 时保留 `ELECTRON_RUN_AS_NODE=1`，并兼容 Windows `schannel`/代理与自签 CA。
3. **数据、语义与时间数学内核（ADR-0007 单一真相源）**：
   - `node:sqlite` WAL + 批事务 `appendFacts[]` + 每 5,000 Fact 持久化 `projection_snapshots(commit_seq)` + 前向作者链熔断 + Watermark >24h 按小时归并 + >90 天结项归档 + 定期 `wal_checkpoint(TRUNCATE)` & `incremental_vacuum`（移除永久 `.writer` 独占锁与 10k 截断 Bug）。
   - **多源断言账本（per-`(entityId, facet)`）**：保留各源原始断言，展示进度按 A4 由客观代码/构建事实推进并标注“门户尚未更新”，同时发射非破坏性 `SemanticDivergence` 提示；人类纠偏/静音作为一等 `Human Fact`，展示层静音（`Muted/Acked`）与内核 `Drifted` 严格解耦。
   - **M:N 关联与跨源身份**：用 M:N 邻接表 + 不可变 `commitSha`/MR IID 有界 2 跳连接替代无界 DFS；多服务 Monorepo 构建锚定 `Service/Release` 节点扇出；开放独立待办/故障边。主体严格按 `(sourceInstanceId, externalId/email)` 建键，绝不按展示名或去域名合并，区分 `human | bot | service`，支持多角色 `participants[]`。
   - **时间数学**：严格分离 `CivilDate`（业务日）与 `InstantMs`；计划日期可空（`scheduled | tbd | unbounded`）；日历天改双正交维度 `workStatus(workday|weekend|statutory-holiday|makeup-workday) × releaseStatus(open|freeze|release-window)`；追加式 `ScheduleRevisionFact` 保留完整多次改期历史。
4. **采集、登录与极简 GitOps 分发（单企业槽位 A3）**：
   - 全系统唯一登录引擎（Stage A/B 共用、fail-closed 422 零假成功、Skill 禁翻宿主源码）；开源平台绝不做 Stage A 字段探测（仅 1s 静态连通与关联规则确认）。
   - **Day-90 门户改版熔断器（Schema-Drift Circuit Breaker）**：响应结构缺失或基数骤降 >50% 立即 fail-closed 拒删本地缓存，发射 `SchemaDrift`/`UnmappedEnum` 痛觉 + 一键复制脱敏报告 + `dry-run` 快修与无损 `mapping-patch` 重投影。
   - **同步反惊群与 GitOps**：±25% 随机抖动 + 条件 GET（`ETag`）+ 主机并发上限 + 空闲降频；持久化 `subscriptions` 表钉死 Git Tag/SHA，支持 4 条无死结冷启动引导（交互 Git 登录 / 内网 HTTP Tarball / 离线单包拖入 / 只读 Deploy Token），进程内停稳同步器后热重载配置防 Windows 文件锁，补一键无密钥个人配置导出/导入。
5. **DSH 原生神经接口**：
   - 客户端通过 `ctx.sessions.create/retain/prompt` 驱动临时原生会话（A5）；痛觉反射挂接 Cordis 事件 `tools/pre-execute`、`tools/post-execute`（附加 `additionalContexts`）与 `agent/pre-step`；
   - `ctx.systemPrompt.context()` 保持**严格确定性**（严禁放易变时间戳打穿 Prompt Cache）并按焦点相关性+时间衰减裁剪；
   - 会话自动关联采用**启动/确认锁存（Latch）**，绝不因单仓库中途切换 `HEAD` 分支静默投毒已有会话；
   - 挂载极轻顶栏 `conversation.session.header.actions` 与精简侧栏 `conversation.session.panel.section`。
6. **混合空间时间轴与认知视觉设计**：
   - **混合表面渲染**：左侧多层级树保留虚拟化 DOM（`role="treegrid"`，原生文本复制/键盘导航/折叠「未排期 (N)」组）；右侧时间平面采用纯 TS **Canvas 2D 单表面 + 行高前缀和 + 行内时间二分查找 + 语义 LOD + CJK `measureText` 缓存**（放弃 `rbush`，省掉展开折叠 $O(N\log N)$ 重建），兼容 Windows 125%/150% 非整数 DPR；选中气泡 `pointer-events: auto` 带一键复制芯片（`ID/分支/SHA/URL`）+ `Ctrl+C` + 内建 `Ctrl+F`。
   - **正交视觉通道**：砍掉装饰彩虹条 `data-ink="0..5"`；4 种工作态用几何轮廓区分（需求=圆角条 / 故障=尖角菱形 / 技术债=虚线开放条 / 发版列车=细竖线+顶旗）；封网用 4–8% 中性斜纹底纹；过期源降饱和+虚线框；红/琥珀专留痛觉与漂移；默认 ≤3 叠加层、每行 ≤2 子轨；重排做 `≤350ms` FLIP 锚点恒常性过渡；末端纵向时间线按 A2 整屏专注切换；顶部常驻隐藏/过滤条数徽章；明确分离「空间层级返回」与「`ViewSpec[]` 排布 Undo」两套栈；顶栏 ≤74px + 650–900px 窄分屏容器查询 + 底部低透明毛玻璃全宽胶囊 + ≥96px 底部安全留白区（A1）。

---

## 4. 严格自底向上因果实施顺序（Layer 0 → Layer 4，零返工）

### P0 · Layer 0：工程门禁换血、DSH 宿主实测与环境底座（先治 `#22 / #16 / #6`）
- 确认并锁定桌面版 DSH 真实打包契约（Node 24.22.3、React 19.3.1 四件套 external、`jsx: 'automatic'`、清理废弃 bundle 与 `effect@4.2.0`）。
- 升级 `scripts/check-architecture.mjs`：解绑旧 R-101/固定像素坐标检查；新增 `contracts` 唯一协议枚举静态扫描、模块扇出耦合与软行数阈值、`dist/dsh/client.js` 真实打包校验、禁引旧 R-101 运行态。
- 落地唯一 Windows 静默子进程封装（防闪窗/弹窗/孤儿子进程）与标准化一键安装/清理桌面 DSH 脚本。
- 新建零 Mock 真打包黑盒 E2E + **100 需求 × 12 仓库 × 300 事件 × 1 失效源 × 60 字中文标题 × 125%/150% DPR 清晰度与明暗/色盲对比度**压测门禁；确立 `/__worknerve/v2/*` 隔离切流命名空间与挑刺式审查规范。

### P1 · Layer 1：唯一契约、ADR-0007 数据内核与单层增量投影（治 `#1 / #9 / #15底座 / #19底座`）
- 在 `@worknerve/contracts` 冻结唯一跨端契约（`ProbeAuthMode` / `LayerId` / `SelfIdentity` / `SourceWatermark` / `SseDelta` / 版本化 `ViewSpec` 外壳）。
- 落地 `node:sqlite` WAL + 批事务 `appendFacts[]` + 每 5k Fact `projection_snapshots` + 前向作者链熔断 + Watermark 归并/归档/vacuum + Schema 自动迁移 + 脱敏诊断流。
- 落地多源断言账本（按 A4 支持展示进度推进与门户未更新标注）、M:N 关联有界 2 跳连接、跨源身份无碰撞消歧、时间数学内核（`CivilDate` / 可空排期 / 双正交日历 / `ScheduleRevisionFact`）与人类纠偏/静音 Fact。
- 以 100 节点压力夹具 + 多源冲突 + 1 失效源纯后端黑盒测穿（增量 <50ms）。

### P2 · Layer 2：唯一登录引擎、本机优先采集与极简 GitOps 分发（治 `#8 / #18体验 / #14 / #2 / #3 / #17 / #20分发`）
- 合并删除重复登录引擎与重型 6 步向导，落地全系统唯一登录引擎（fail-closed 422、Skill 禁翻源码）。
- 落地 L0 本地 Git/会话/日历 → T1 本机 `git`/`gh`/`glab` CLI 优先 → T2 极薄独立开源插件（零 Stage A 字段探测）→ T3 声明式自建门户。
- 落地 Day-90 门户改版熔断器（`SchemaDrift`/`UnmappedEnum` + `dry-run` + 无损 `mapping-patch`）、±25% 抖动/`ETag` 同步反惊群、单企业槽位（A3）透明配置 + 持久化 `subscriptions` 表 + 4 条冷启动分发路径 + 进程内停稳热重载与个人配置导出/导入。

### P3 · Layer 3：DSH 原生神经接口层（治 `#4协议 / #5 / #12 / #13宿主 / #19上下文`）
- 删除 `ask-map-analyzer`（2,071 行）与 `copilot-session-bridge`（853 行）及手动 4 分区配对逻辑。
- 注册 4–5 个原子原生 Tool（`query_facts / set_canvas_view / link_session / sync_source`）并与 Layer 4 联合冻结 `ViewSpec`。
- 落地客户端 `ctx.sessions.create/retain/prompt` 临时原生会话直连（A5）、会话启动/确认锁存绑定（Latch）、严格确定性且带注意力衰减裁剪的 `ctx.systemPrompt.context()`、以及 Cordis `tools/pre|post-execute` 实时痛觉反射。

### P4 · Layer 4：混合空间时间轴、React 19 TSX 统一外壳与全链路终验（治 `#10 / #11 / #7 / #21 / #4UI / #13UI / #15UI / #20UI`）
- 原子切换 `/__worknerve/v2/*` 并物理删除 5,195 行手写 `h()` `native.ts`、1,832 行巨型 Hook、10 份散装 CSS、重复登录卡与旧 `MapApp`/`AtlasWorkbench`。
- 落地 React 19 TSX + 统一 Design Token + 无头原语（`ownerDocument.body` Portal）+ 细粒度 SSE Delta Store。
- 落地混合表面引擎（DOM 虚拟左树 + Canvas 2D 前缀和/二分/LOD 右轴）+ 正交视觉编码 + FLIP 恒常性 + 整屏专注纵向时间线（A2）+ 底部低透明毛玻璃全宽胶囊与 ≥96px 安全留白（A1）+ 顶栏 ≤74px + 650–900px 窄分屏适配 + 原生会话顶栏/侧栏脉搏 + 视角记忆与分离 Undo 栈 + 99% 日常与 1% 维护入口分离。
- **终验**：真实打包 `dist/dsh/client.js + host.js` 全链路零 Mock 黑盒 E2E + 100 节点 60fps/DPR/对比度压测 + 桌面版 DSH 实装冷启动复验。

---

## 5. 22 项事实问题全量清零追踪矩阵

| # | 客观问题摘要 | 归属层 | 明确处理动作 | 不可绕过的黑盒验收断言 |
|---|---|---|---|---|
| **#1** | ADR-0007 内核与运行态两张皮 | L1 | SQLite WAL Fact 日志 + 单层纯函数投影直接驱动运行态 | 写漂移/过期 Fact 后画布与会话帧直接反映 MECE 状态变化 |
| **#2** | 公共开源连接器混入内核且薄 | L2 | 物理拆出内核；T1 优先本机 `git/gh/glab`，T2 极薄独立插件 | 静态门禁校验内核零平台硬编码；本机有 CLI 时优先命中 T1 |
| **#3** | 开源平台 Stage A 乱探测字段 | L2 | 仅 1s 静态连通与关联规则确认，绝不探测标准字段 | 接入模拟 GitLab/Jenkins 全程 0 字段字典输出、≤1 步登记 |
| **#4** | 底部胶囊是山寨 Copilot + 正则排布 | L3/L4 | 砍旁路 Copilot 与正则；直连临时原生会话（A5）+ `ViewSpec` Tool + 毛玻璃全宽胶囊（A1） | 自然语言重排画布 + ≤3 行结论 + 0 聊天抽屉 + 显式转出才进侧栏 |
| **#5** | 关联会话是手动 4 分区配对表 | L3 | 废弃手动配对表，分支/编号高置信度启动锁存（Latch） | 分支含 `REQ-501` 自动锁存，中途切分支绝不篡改已有会话绑定 |
| **#6** | 4 代历史遗产焊在同包 | L0/L4 | `/__worknerve/v2/*` 立新替旧，L4 原子切流整片删旧 | `dist/dsh/client.js + host.js` 显著瘦身并通过真实包体门禁 |
| **#7** | 详细态不跟手/拖影/难排布 | L4 | DOM 左树 + Canvas 2D 前缀和/二分/LOD 右轴 + 整屏纵向时间线（A2） | 100 节点 60fps + 125%/150% DPR 清晰度 + 0 撕裂拖影 |
| **#8** | 4 套登录引擎 + 4 份冲突枚举 | L0/L2 | 合并唯一登录引擎与卡片 + `contracts` 唯一枚举静态校验 | 真实 `client.js` 表单提交门户 1 次成功拿 Cookie，0 重输 |
| **#9** | 8 层 12,000 行数据翻译胶水 | L1 | 替换为 `Fact Log → 单层纯函数增量投影 + 5k 快照` | 架构门禁校验收束，增量更新 <50ms 且冷重放不卡主线程 |
| **#10** | 10 份 4,452 行 CSS 无设计系统 | L4 | 单一 DSH 联动 Design Token + React 19 无头原语 + 正交视觉通道 | 0 原生 `<select>`、明暗+色盲对比度达标、650px 窄屏可用 |
| **#11** | 手写 `h()` + 5,195 行单体 + 巨型 Hook | L0/L4 | 宿主 React 19 TSX（`jsx: automatic`）+ 细粒度 Store + 耦合门禁 | 新前端 100% 标准 TSX，Portal 挂 `ownerDocument.body` 无裁切 |
| **#12** | 只有半个神经系统，缺开发流反射 | L3 | 接 Cordis `tools/pre|post-execute`（`additionalContexts`）实时轻提醒 | 封网/构建失败时工具执行后实时注入非阻塞痛觉提示 |
| **#13** | 80% 时间在 DSH 原生编码会话 | L3/L4 | 挂载 `conversation.session.header.actions` 轻脉搏 + 极简侧栏 | 编码会话内直接可见归属与痛觉，一键跳工作台精确时间点 |
| **#14** | 冷启动倒置（L2 挡在 L0 门口） | L2 | L0 零配置本机 Git/会话/日历直接生成真实工作脉搏 | 空状态 0 企业配置即可在时间轴看到真实本地仓库/分支/会话 |
| **#15** | 跨源身份脆弱 & 单源局部失效 | L1/L4 | 无碰撞主体键 + 多角色 `participants` + 单源 Watermark 降饱和降级 + A4 进度推进标注 | 同名/个人邮箱不误并；1 源 401 其余源新鲜且一键续登；跨源推进注明门户未更新 |
| **#16** | 旧 R-101 与固定像素坐标测试绑架 | L0 | 正式解绑 R-101 运行态与像素测试（保留只读原件） | 主门禁完全切向零 Mock 黑盒行为与可读性契约 |
| **#17** | Adapter 资产不可读/难维护 | L2 | 透明声明式配置目录 + Day-90 改版熔断器 + `dry-run` + 无损 `mapping-patch` | 人工改 1 行规则重载生效不毁会话绑定；门户改版触发熔断不删库 |
| **#18** | 体验侧封堵（重型安全暂缓） | L2/暂缓 | 重型安全暂缓；登录/探测失败返回明确 422 并禁 Agent 翻源码 | 故意失败返回明确错误与下一步，Agent 0 次翻查 `host/client.js` |
| **#19** | 3 条需求玩具规模，无企业级承载 | L0/L1/L3 | 100 节点压力夹具 + ±25% 抖动/`ETag` 同步 + SSE Delta + 确定性上下文裁剪 | 100 需求×300 事件压测达标、无惊群、不打穿 Prompt Cache |
| **#20** | 角色混杂 & 缺团队分发 | L2/L4 | 99% 日常与 1% 维护分离；单企业槽位（A3）+ 持久化 GitOps 订阅/4 路径引导/更新回退 | 新同事零死结订阅、上游更新一键升级/回退且不丢个人凭据 |
| **#21** | 模具死绑单条需求，缺 4 工作态与 6 图层 | L1/L4 | 时间轴 × 多层级树 + 6 图层 + 4 轮廓工作态 + 未排期树组 + 调休封网双正交日历 | 黑盒验证 6 图层开关、4 工作态区分、M:N 关联、调休+封网共存与改期轨迹 |
| **#22** | 元病根（Goodhart 定律与沉没成本） | **L0** | 耦合/枚举/包体门禁 + 零 Mock 真打包 E2E + DPR/可读性校验 + 挑刺审查 | 故意注入枚举漂移/假成功/无字色块作弊时 L0 门禁 100% 拦截 |

---

## 6. 2026-12-31 演进决策归档：统一可插拔 Adapter 注册表、个人/系统/企业同构零密钥资产与三页签数据源工作台（AGENTS.md §3.1）

**状态：Accepted & Implemented（2026-12-31 落地于 `adapter-foundation` 分支，对齐 [ADR-0005](0005-enterprise-adapter-foundation-and-workshop.md)、[ADR-0006](0006-system-level-adapter.md) 与 [ADR-0007](0007-worknerve-formal-kernel.md) 并正式冻结数据源管理演进边界）。**

### 6.1 决策 1：统一可插拔 `AdapterRegistry` 与 `personal | enterprise | system` 同构零密钥资产骨架

- **状态**：Accepted（已落地于 `packages/dsh-plugin/src/backend/v2/adapter-registry.ts`、`personal-source-store.ts`、`v2-host-sync-runner.ts` 与 `v2-layer2-routes.ts`）。
- **理由**：
  1. 既有实现将 GitLab / GitHub / Jenkins / iCal / Portal 同步硬编码分散在多处 `if/else` 分发中，个人用户无法脱离企业 GitOps 直接导入自定义声明式 JSON 门户映射，也缺乏统一的 `AdapterScope`（`personal | enterprise | system`）注册表分发契约。
  2. 通过自描述契约 `AdapterDescriptor`（暴露 `id`、`kind`、`scope`、`origin`、`readOnly: true`、`capabilityRef`、`authModes`、`defaultAuthMode`、`fields[]` 及 `sync(ctx)`）统一调度所有内置源、本机 CLI（`cli-gh`/`cli-glab`）、外部只读命令（`external-command`）及未来自定义适配器，确保所有入站源只发射确定性 ADR-0007 Fact（零 LLM 逐次参与）。
  3. 严格贯彻 ADR-0005 §8 与 ADR-0006 §2.1：开源平台的 `projectPath`、`jobPath`、`repo` 字段全部声明为 `required: false`（留空即按当前用户权限自动发现）；**`scope: 'system'` 单业务系统级适配器强制沿用独立 Git 仓库维护与 GitOps 订阅/回退机制（ADR-0006 §2.1），本轮仅在 `AdapterRegistry` 保留 `scope: 'system'` 类型接缝，严禁混入 `personal-sources.json`、`POST /adapters/register`、`worknerve_register_source(register)` 或 `PersonalProfileV2`（收到非 `'personal'` 请求一律 HTTP `422` fail-closed 拦截）**；采集边界严守**只读 HTTP/CLI/Fact 命令，不引入数据库直连驱动、SSH 驱动或宿主外置 MCP 驱动**，保持极薄事实内核与零凭据泄露面。
- **影响**：
  - 新增 `GET /__worknerve/v2/adapters`、`POST /__worknerve/v2/adapters/local`、`POST /__worknerve/v2/adapters/register` 三条隔离命名空间路由。
  - `PersonalSourceAsset.scope` 收敛为唯一字面量 `'personal'`，个人本地登记与导入资产原子持久化至 `personal-sources.json`，不侵入 `dsh-unified-host.ts` 宿主胶水；严格维护**企业包最高优先级**（试图覆写活动团队包 `sourceId` 返回 HTTP `409`），任何含凭据模式、敏感键或 `scope: 'system'` 的本地个人注册请求均 fail-closed 返回 HTTP `422`。
- **证据**：
  - `tests/integration/layer2-adapter-registry-migration.test.mjs`（Test 1–4 覆盖自描述元数据、自定义注册与统一调度、个人门户直连、`scope: 'system'` 本地登记 `422` fail-closed 拦截、企业 `409` 抢占拦截、密钥 `422` 拒绝与外部命令 Fact 宿主覆写校验）。
- **替代关系（Superseded）**：
  - 替代旧版分散在 `v2-host-sync-runner.ts` 中的平台硬编码分支与“仅企业 GitOps 可注册声明式门户映射”的受限模式；放弃在核心插件内堆叠 DB/SSH/MCP 重型连接器驱动或在 UI 中提供临时系统包本地上传/切换表单的备选方案。

### 6.2 决策 2：本机宿主发现（Host Discovery）与可迁移零密钥个人资产包（`PersonalProfileV2`）分离

- **状态**：Accepted（已落地于 `enterprise-config-gitops.ts`、`personal-source-store.ts` 与 `adapter-registry.ts`）。
- **理由**：
  1. 换机迁移时，本机磁盘路径（`localDirs`、`localIcsFiles`）及本机登录态强绑定当前机器，而个人声明式门户、个人外部只读命令引用、远程 Git 仓库 URL 与偏好视图属于可随人迁移的逻辑资产（系统级包由独立 Git 仓库管理，不混入 `PersonalProfileV2.personalSources`）。混在一起会导致跨机导入失效或泄漏本机目录结构/凭据。
  2. 外部只读命令适配器（`external-command`）虽能以零 SDK 膨胀扩展任意内部只读数据源，但直接跨机自动执行存在命令注入与供应链风险。
- **影响**：
  - **严格分层**：`localDirs` 与 `localIcsFiles` 仅作本机宿主发现态（支持经 `POST /adapters/local` 动态增删本地 Git 目录与 `.ics` 日历文件并即时触发 L0 同步），导出 `PersonalProfileV2` 时**强制剔除所有本机磁盘路径**并对 `baseUrl` 做凭据/敏感查询参数脱敏；可迁移资产统一收口在 `PersonalProfileV2.personalSources`。
  - **外部命令纵深防线**：
    - 注册与执行双层拦截 Shell 包装器黑名单（`cmd`/`cmd.exe`/`powershell`/`pwsh`/`sh`/`bash`/`zsh`/`wsl`/`cscript`/`wscript`/`mshta` 等返回 HTTP `422`），禁止 `env` 任意覆盖与内联 CLI 密钥参数（`--token=` 等），强制经唯一 `execSilentCommand` 执行并在 `timeoutMs` 超时强杀进程树。
    - 宿主强制覆写 `authorKind: 'adapter'`、`sourceId`、作用域 `spaceId` 与单调 `occHlc`，任何伪造 `authorKind: 'human'`、非 JSON 输出、含密钥载荷或未支持 Fact 类型均 fail-closed 记 `health: 'error'` 且零脏数据入核。
    - **跨机导入隔离（Quarantine）**：所有随 `PersonalProfileV2` 导入的 `external-command` 源无论原配置状态如何，一律强制落盘为 `enabled: false, requiresLocalApproval: true`，不自动调度执行，须用户在新机器显式点击“本机批准”后方可启用。
- **证据**：
  - `tests/integration/layer2-adapter-registry-migration.test.mjs`（Test 2 验证本地 Git 目录与 `.ics` 封网/常规日程增删与 400 校验、模拟 `gh`/`glab` CLI 标准化与 401 过期；Test 4 验证 4 类 Fact 宿主覆写、Shell 绕过 422、伪造/畸形/密钥载荷阻断与超时强杀；Test 5 验证双运行时 A→B 零密钥无路径迁移、`external-command` 强制隔离及篡改配置 422/400 拦截）。
- **替代关系（Superseded）**：
  - 替代仅迁移 `repoRemoteUrls` 与单一订阅槽位的初版 `PersonalProfileV2`；拒绝“跨机导入自动信任外部命令”或“在个人配置中保留本机绝对路径与静态 Token”的备选方案。

### 6.3 决策 3：AI 驱动发现优先与去平台预设的三页签数据源管理弹窗（`已接入与本机` / `接入数据源` / `团队配置与迁移`）

- **状态**：Accepted（2026-12-31 维护者明确拍板并落地于 `packages/contracts/src/kernel.ts`、`v2-agent-tools.ts`、`v2-host-bootstrap.ts`、`dsh-unified-host.ts` 以及 `packages/dsh-plugin/src/client/v2/DataSourceTabs.tsx`、`UnifiedLoginModal.tsx`、`WorkNerveV2App.tsx`、`store.ts`）。
- **理由**：
  1. 维护者明确指出真实开发者环境往往以本机 `git`、已装 MCP/CLI 与自建内部系统为主，**不应在 UI 中预设硬编码的 GitLab / GitHub / Jenkins / iCal 平台表单下拉框，也不应向用户展示本机未安装或未登录的 `GitHub CLI (gh)` / `GitLab CLI (glab)` 占位卡片**。
  2. 将**一次性发现与接入**交给 DSH 原生 AI 会话（扫描本机 Git 仓库、已安装 MCP、可用 CLI 与可达门户，在用户确认后调用第 5 个原子原生工具 `worknerve_register_source` 完成零密钥登记），而**日常后台持续同步仍 100% 保持确定性、零 LLM 逐次参与**（严格遵守 `AGENTS.md §4`）。
  3. 维持**3 个扁平页签、零多步向导、零嵌套折叠、零原生 `<select>`**，兼顾 React 19 + Light/Dark 双主题与 650px 窄分屏可读性，并严守 `<500` 行/文件模块门禁。
- **影响**：
  - **新增第 5 个原子原生工具 `worknerve_register_source`**：支持 `discover | list | register | remove | add-local | remove-local`。其中 `discover`（并在 `list` 一并附带）以 `<1.5s` 静默无窗口只读探测真实本机家底（L0 Git 仓库与脱敏 Remote 主机/URL、DSH 宿主当前挂载的 MCP 服务名称清单、本机 PATH 中真实已安装的研发 CLI 清单、本地目录/`.ics` 与已接入源摘要，零凭据、零虚构未安装工具）；`register` 仅接受 `scope: 'personal'` 零密钥只读源，与 HTTP 接口共用同一 `personalStore` 安全边界（`scope: 'system'` 强制 `422`、密钥 `422`、Shell 包装器含 `.exe`/`.cmd`/`.bat`/`.com` 黑名单 `422`、团队包 `sourceId` 防覆写 `409`）。
  - **Tab 1 `已接入与本机`（默认激活）**：统一展示自建/团队包/本机接入源状态与健康徽章（含 `立即同步`、单源定向 `续登`、`排查结构`、`本机批准`、`断开`）；下方紧凑本机环境区展示法定日历就绪、已发现 Git 仓库、本地目录与 `.ics` 增删，以及**仅当本机真实已认证非 git CLI 存在时才渲染的 CLI 行**，并附“让 AI 扫描 ✦”引导入口。
  - **Tab 2 `接入数据源`**：普通模式完全移除硬编码平台下拉预设与任何系统包临时上传/作用域切换控件，主界面仅突出展示 **AI 智能扫描并接入（推荐）** 主卡片（唤起 DSH 原生会话，提示词明确指引首步调用 `worknerve_register_source({"action":"discover"})` 获取本机真实 Git/MCP/CLI 快照并经用户确认后登记，无宿主会话上下文时降级为一键复制提示词）；**导入声明式 JSON 映射**与**登记外部只读命令**收进底部默认折叠的 `高级：离线手动导入与命令登记`（`wn-advanced-manual-toggle`）；仅当用户在 Tab 1 点击特定已接入源的 `续登` 或带预填 URL 进入时，才切换为聚焦的**单源续登表单**（无平台类型下拉，保留鉴权模式 `CustomSelect` 与凭据更新，可一键返回通用接入）。
  - **Tab 3 `团队配置与迁移`**：聚焦单企业槽位 GitOps（A3 订阅/更新/安全回退，并注明 ADR-0006 §2.1 单业务系统配置包将沿用同一套独立 Git 仓库订阅与回退机制按需挂载）、漂移诊断横幅、`跨机配置迁移（无密钥）` 卡片（`PersonalProfileV2` 导出/导入与外部命令需本机批准提示）及单一可折叠高级门户映射 `dry-run` 预检。
- **证据**：
  - `tests/integration/layer2-adapter-registry-migration.test.mjs`（Test 6 验证第 5 个原子原生工具 `worknerve_register_source` 的 `discover` 真实 Git/MCP/CLI 快照、`list` / 声明式门户与外部命令 `register` / `add-local` / `remove` 及 `scope: 'system'`、密钥与 Shell `422` fail-closed）；
  - `tests/integration/layer3-neural-interface.test.mjs`（验证原生工具集与神经接口契约）；
  - `tests/integration/layer4-real-bundle-e2e.test.mjs` §7（真打包三页签切换、`0` 原生 `<select>`、无未认证 `GitLab CLI` 卡片、无硬编码 `wn-login-platform` 下拉、AI 扫描/JSON 导入/外部命令三卡与跨机迁移卡片断言）；
  - `tests/host/dsh-v2-real-profile.mjs`（真实隔离桌面 DSH 宿主三页签交互、Tab 1 `续登` 进入聚焦单源续登并返回 Tab 2 通用接入、及 `WORKNERVE_MODAL_SCREENSHOT_DIR` 3 页签 × 明暗 6 图实景视觉验收）。
- **替代关系（Superseded）**：
  - 替代初版两页签静态表单以及带硬编码 GitLab/GitHub/Jenkins/iCal 平台预设下拉与未登录 CLI 占位卡的早期三页签草案（`initialTab` 仍兼容 `'everyday'` / `'maintainer'` 映射至 `'connected' | 'add' | 'team'`），同时彻底摒弃多步向导与原生 `<select>` 控件。
