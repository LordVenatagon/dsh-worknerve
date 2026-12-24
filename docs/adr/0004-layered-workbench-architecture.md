# ADR 0004 · NextGen 工作台分层内核、多现场会话与开放声明式图层引擎

**2026-12-23，维护者确认彻底重构方向，沿用 [DD-09](../architecture/software/WORKBENCH.md#dd-09)、[ADR 0003](0003-workspace-operations.md) 与原 P2 / R-101 回退。** 本决定归档 NextGen 客户端 Wave 1（共享观察内核、纯 TS 相机拆分、单主体多现场会话、薄 React 壳层）与 Wave 2（开放声明式全局图层引擎、统一聚合避让与角色预设）的结构边界、方案取舍与回退约束。本文记录已确认架构边界，不代表正式验收。

## 背景与方案比较

在 ADR 0003 落地后，工作台已具备统一观察会话，但 `camera.ts`（几何布局、动画插值与打断状态机混杂）和 `surface.ts`（千余行 UI 壳层、状态同步与 14 类弹层耦合）仍难以支撑多现场切换与大规模渲染演进；图层侧则将 `tasks`/`documents`/`activity` 硬编码为 3 组粗粒度分支，碰撞避让分散在 `routes.ts`、`stageMarks.ts`、`timeline.ts`、`inlineRoute.ts` 与 `layerView.ts` 中，新增 Adapter 图层无法免改布局代码直接接入。

- **为什么采用五层纯 TS 无环 DAG，而非维持单体或引入 `d3-zoom`：** 对比（1）继续在单体 `camera.ts`/`surface.ts` 上增量补丁、（2）引入 `d3-zoom` 等外部库、（3）拆分为零循环依赖的五层纯 TS 结构（`data`/`geometry`/`viewport` 等底层领域 → `scene.ts`/`targetResolve.ts` → `cameraTypes.ts`/`cameraLayout.ts`/`cameraMotion.ts`/`camera.ts` → `observation.ts`/`workspaceSessions.ts` → `surfaceChrome.ts`/`surfacePopovers.ts` 与 4 个薄 hooks 组装的 `surface.ts`）。NextGen 需要各向异性双轴缩放（时间精度与行密度独立或联动）、自定义跨层手势仲裁与反向打断回滚；纯 TS 保持零新增 npm 依赖、Windows/内网 pnpm 友好以及无浏览器 Node 环境的完全确定性。
- **为什么采用单查看者多现场会话管理器 + `scene.ts` v1 零自由文本持久化：** `workspaceSessions.ts` 在单一授权查看者与单一企业上下文内管理多份可切换的观察现场（上限 8 个，不构成后置到第二大版本的多企业/多账号切换 UI）。通过单一 `AbortSignal` 围栏与查看者身份核对实现原子同步撤权；通过绑定到具体相机的 `HostSource` 工厂保持单 `CameraHost` 交接语义，避免后台现场或迟到 rAF 帧反向覆盖当前现场。持久化继续沿用 `worknerve.nextgen.scene.v1:` 与 `version: 1`，仅追加白名单校验的 `enabled` 与 `layerPreset`，并以同前缀兄弟键 `:scenes` 保存多现场包——不存任何用户自由文本、搜索词或业务正文，撤权时由既有 `clearSceneStorage()` 一次同步清空。
- **为什么升级为开放声明式全局图层引擎：** 将内置层与外部 `adapter/*` 统一到 `LayerSpec` 声明式注册表与唯一授权事实池（`layerModel.ts`），确保任何图层都不能凭空构造事实、日期、归属、风险或权限。内置拆分为 7 个一等图层：`my-work`（本人工作）、`risks`（风险与阻塞）、`tasks`（任务）、`deliverables`（交付物）、`changes`（改期与变更）、`agent-activity`（Agent 活动与待确认）、`people`（协作者/责任人），同时通过现有 `NextGenMapLayer` 契约以同等公民身份接入 `adapter/*`（继续拒绝外部 `person`/`phase` 目标与位置索引改期引用，不改 `packages/contracts/` 契约）。通过旧 ID 别名映射（`documents` → `deliverables`、`activity` → `changes` + `agent-activity`）保持既有调用与存储兼容；提供角色/场景预设（默认 `auto` 保持既有首屏视图与渐进缩放体验），并与 `workScope` 软联动、允许随时手工覆盖。由 `layerAggregate.ts`、`collisionEngine.ts` 与 `layerRenderer.ts` 统一聚合、优先级分层避让（Adapter 优先级受限，不可挤掉阶段骨架或高优异常）及抑制项归口，同时以可注入的 `RowGeometrySlice` 为 Wave 3 的 Focus+Context 动态行高与 200 需求/2000 任务纵向虚拟化预留零返工接缝。

## 决定

- **物理目录布局与架构守卫：** `packages/dsh-plugin/src/client/workspace/` 按职责拆分为九个子目录（顶层仅保留 `MapApp.ts` 入口）：`domain/`（业务投影、时间几何与信号）、`camera/`（纯 TS 视口、镜头布局/插值与手势输入）、`session/`（观察内核、多现场会话、场景持久化与宿主传输）、`layers/`（声明式图层规格、事实池、聚合、碰撞求解与通用渲染）、`map/`（总览路线、阶段条带、详情抽屉与关系视图）、`shell/`（薄 `surface.ts` 壳层、4 个 hooks、工具栏/弹层与 `sceneSwitcher.ts`）、`icons/`（统一 24×24 线框图标与时间轴几何标记系统）、`styles/`（纯样式模块）和 `i18n/`（纯文案与语言环境）。由 `scripts/check-architecture.mjs` 静态守卫全图零循环导入以及跨目录与纯内核依赖边界（`styles/`、`i18n/`、`icons/` 为纯叶目录；`camera/` 不反向依赖 `layers/`/`map/`/`shell/`/`styles/`/`i18n/`；`domain/`、`session/`、`layers/` 不依赖 `map/`/`styles/`；13 个纯内核文件禁止依赖 `shell/`/`map/`/`styles/`）。
- **统一 24×24 图标与时间轴几何标记系统：** 图标与地图几何标记统一收口到 `workspace/icons/`（供 `atlas/icons.ts` 与工作台组件共用），统一 24×24 视窗、描边比例与时间轴计划/实际/异常/交付物几何语义，避免各视图散落硬编码 SVG 路径或不一致尺寸。
- **严格分层与零耦合边界：** Tier 0–3 保持零 DOM/React 依赖且全目录零循环导入；业务导航与相机状态变更统一经由 `session/observation.ts` 执行，禁止 UI 层直接写 `nav.c` 或绕过会话调用业务跳转。
- **撤权 fail-closed 与存储卫生：** 撤权、销毁或查看者身份变化时，`workspaceSessions.ts` 同步终止全部活跃与后台现场、清理内存快照、解除 `CameraHost` 并调用 `clearSceneStorage()` 清空单现场与 `:scenes` 键；旧句柄后续调用一律返回失效状态。
- **事实权威与图层不变量：** 所有内置层与 `adapter/*` 均从同一授权事实池投影，保留真实时间锚点、输入顺序无关的聚合确定性、`taskMoments` 先过滤后折叠语义及无日期对象的行内可达性；悬停与预览不写入历史或已读回执。
- **保持公共契约与原有界面约定：** 不修改 `packages/contracts/src/nextgen.ts`、不新增外部运行时依赖；多现场界面仅通过维护者批准的 `sceneSwitcher.ts` 提供单查看者、零自由文本的轻量切换（单现场默认仅保留紧凑 `+` 触发器且不增加额外纵向栏位，打开超过 1 个现场时才显示切换条，仍严格限于单查看者/单企业，多企业与多账号切换继续后置到第二大版本）；保留既有 `data-*` 选择器、ARIA 角色与 `Escape` 焦点恢复链路。

## 核验与回退

- **无头与确定性验证：** 86k 步相机差分模糊测试验证 `camera.ts` 拆分与原行为等价；200 需求 / 2000 任务合成基准验证可见窗口布局在 0.28ms 级单帧预算内完成；`nextgen-scene.test.mjs`、`nextgen-observation.test.mjs`、`nextgen-sessions.test.mjs`、`nextgen-map-layers.test.mjs` 与 `nextgen-layer-collision.test.mjs` 覆盖多现场原子同步撤权、存储零自由文本、优先级分层避让与别名兼容。
- **真实宿主回归：** 在无头 Chrome 与安装版 DSH Desktop 上复验 `tests/host/nextgen-personal.mjs`、焦点往返、`320×740` 窄屏、减弱动效、图层预设/预览及撤权恢复链路，并执行独立交叉审查。
- **回退边界：** 本决定仅限 NextGen 客户端内部架构与声明式图层管线重构，不改变业务来源、rc.2 协议、授权模型、SQLite 迁移或发布门槛。回退时整体还原 `packages/dsh-plugin/src/client/workspace/` 对应提交即可；既有 R-101 回退路径与只读冻结的 Atlas 4.5.6 原件全程保持未触碰。
