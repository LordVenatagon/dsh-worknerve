<div align="center">

# DSH WorkNerve

**面向人与智能体的开放式、自适应业务感知基础设施。**

中文 | [English](README.en.md)

**[打开在线工作台](https://lordvenatagon.github.io/dsh-worknerve/)** · [在 DSH 中试用](packages/dsh-plugin/README.md#业务地图试用) · [产品愿景](docs/PRODUCT-VISION.md) · [现行软件设计](docs/architecture/software/README.md#j06) · [工程路线](docs/architecture/software/ENGINEERING.md) · [文档导航](docs/README.md)

</div>

**12 月 17 日要交付的客户数据迁移，16 日能放行吗？** 打开[共享日历](https://lordvenatagon.github.io/dsh-worknerve/#calendar)，点底部「查看迁移测试」，再点「查看第三轮」。4 项验证只通过了 1 项，第三轮仍缺 3 条回执。切到「迁移复测」跟进修复和发布条件。也可以切到 R-101，看看同一天改了两次交付日，工作台和绑定会话分别记住了什么。

[![共享时间地图。12 月 16 日的迁移测试有 1 项未通过、1 项受阻，12 月 17 日有两个阶段。](docs/images/worknerve-calendar.png)](https://lordvenatagon.github.io/dsh-worknerve/)

工作台随系统切换深浅色，默认按浏览器语言显示中文或英文。点顶栏的语言图标切换，手机上从「地图工具」选择。切换只改变界面文字。需求、任务和证据保留来源原文。

## 在同一条时间轴上看进度

初次打开共享日历时，地图以设备本地的今天为中心。点底部时钟定位现在，最细刻度为 5 分钟。演示使用 2026 年 12 月的合成记录。点日期栏左侧的「观察日 12/16」回到演练当天，手机上从「地图工具」定位。

- **先看本人工作。** 首屏优先呈现本人正在推进和需要处理的任务。「我的工作」按本人职责列出未完成任务，包括未排期任务。切换需求范围后，地图重新排列可见行。
- **对照同一天。** 宽屏上指向日期栏的 12/16，R-104 的「迁移测试」和 R-101 的 Implementation 会一起亮起。指向「迁移测试」，沿高亮区域对照 12/13 至 12/16 这四天。阶段条等高，条长按时长成比例。并行阶段各占一行，2 小时的工作也保留真实宽度。
- **辨认进度。** 已完成的阶段有实心底色，放得下时带勾。当前阶段用醒目的青色，下一步用较淡的底色，后续只留轮廓。停在「迁移测试」上或用 `Tab` 聚焦，可同时看到「数据一致性检查」未通过、「异常回退演练」受阻。
- **叠加图层。** 打开「图层」，同时选「任务层」和「交付物」。同一需求中的同一个对象只算一次。缩远时看汇总，放大后沿日期看明细。点需求名旁的数量也能找到没有日期的任务。选「自动显示」恢复默认。图层只影响叠加内容，阶段时间线、日期坐标和访问权限独立。
- **查看阶段。** 点需求名看全程，点整条「迁移测试」直接进入阶段。`4/6` 表示当前是第 4 个阶段，共 6 个。计划为 4 天，实际开始于 12/13，结束时间未知。有起止的范围画时间条，仅有开始标起点，独立日期标在对应日期。总览中点 12/17 的数字可选择「发布决策」或「运行与复盘」。
- **核对改期。** 指向 R-101 名称旁的 `12/24 → 12/26` 查看受影响的两天，点击查看改期记录。切到「任务与资料」可在同一日历上查任务和交付物。
- **调整视野。** 滚轮浏览。在总览中用 `Ctrl` 加滚轮或双指捏合缩放，反向操作可恢复之前的比例。日期栏滚轮或 `[`、`]` 只调时间，`Alt` 加滚轮只调行密度。
- **回到原处。** 进入需求、阶段或任务后，按住 `Ctrl` 向下滚一次，沿实际来路退一层。点「返回总览」可直接回总览。`Esc` 也可恢复打开对象前的清单。用 `−` 或双指捏拢先缩至当前对象的初始视野，再按一次或捏拢到「松开返回上一级」后松手。横向长滑至「松开切换」可换到相邻阶段。

## 试试这三个场景

点场景名直接进入，用页面底部的按钮逐步接收更新。切换场景或点右下角的重放按钮可以从头开始。

| 场景 | 试着操作 | 核对结果 |
| --- | --- | --- |
| [共享日历](https://lordvenatagon.github.io/dsh-worknerve/#calendar) | 打开周岚的「我的工作」，找到「全量回归」。回到日历，点「接收新动态」，在「动态」里打开 R-103。 | 22 条需求中有 16 条进行中。第一批 5 条未读涉及 2 条需求。R-103 交付日从 12/14 推迟到 12/30，已超期的实施节点仍要跟进。 |
| [两次改期](https://lordvenatagon.github.io/dsh-worknerve/#schedule) | 点「接收第一次改期」，从「动态」打开 R-101，展开「查看改期依据」。保持详情打开，接收第二次改期，再点「核对会话」和「再读一次」。 | 10:30 联调窗口后移，交付从 12/18 改到 12/20。14:45 增加回退演练，交付改到 12/22，验证节点仍在 12/20。会话一次列出两条依据，再读时显示无新增。 |
| [迁移复测](https://lordvenatagon.github.io/dsh-worknerve/#migration) | 从 R-104 第三轮失败开始，依次接收新动态、修复和复测。点「看发布决策」，再打开「异常回退演练」。 | 三次测试分别缺 128、12、3 条回执。第四轮通过的只有 12/16 版本，另两个版本仍未通过。发布前 4 项验证只通过了 1 项，回退环境还缺全量快照。 |

<details>
<summary>对照改期依据和复测记录</summary>

第一条依据 `TRIAL-101-7` 仍指向当时的 12/20。第二条依据 `TRIAL-101-8` 把当前交付日改到 12/22。点「定位发生时间」和「定位新计划」可以分别查看事件和计划日期。

[![R-101 第一条改期记录保持展开，当前交付计划已更新到 12 月 22 日](docs/images/worknerve-change.png)](https://lordvenatagon.github.io/dsh-worknerve/#schedule)

在第三轮失败记录旁，可以看到同版本的第四轮复测。点「一致性复测报告」查阅结果，按 `Esc` 回到原处。

[![R-104 第三轮缺 3 条回执，第四轮通过，三个版本的结果仍不一致](docs/images/worknerve-retest.png)](https://lordvenatagon.github.io/dsh-worknerve/#migration)

</details>

**演示数据**均为合成。表中时间对应 UTC+8。事件时刻随设备时区显示，计划日期和交付判断保留来源口径。日历统一标「班」「休」。项目日历优先，其他日期参考中国大陆 2026、2027 年安排。点日期可核对来源。两次改期从 12 月 15 日的独立来源开始。共享日历和迁移复测使用 12 月 16 日的另一组记录，其中 R-101 已改期四次，交付日为 12/26。

在线页用当前 NextGen 工作台回放构建时经业务内核和 SQLite 生成的授权视图与会话摘要。已读、撤权和重新连接只在页面内演练。要观察来源自动送达、重启后保留历史和原生会话读取，请在获准的 Windows 安装版 DSH Web 中打开「需求动态」，按[独立来源试用](packages/dsh-plugin/README.md#等一次独立来源改期)和[会话复验](packages/dsh-plugin/README.md#session-changes)操作。[使用场景与验收边界](docs/PRODUCT-ROADMAP.md#dsh-first)

## WorkNerve 是什么

企业已有需求、代码、构建、测试等平台，人与 Agent 却仍要反复寻找背景、确认进展和关联执行证据。WorkNerve 连接这些系统，形成可追溯、可授权消费、持续演进的业务认知。Workbench 是面向人的观察空间，DSH 是第一大版本优先深度融合的宿主，WorkNerve 业务内核保持独立。

它不是替换 Jira、禅道、GitLab、Jenkins 或 DSH 的另一个管理系统，也不是只汇总数据的看板。外部系统继续拥有正式业务事实和权限；Agent 的执行完成不自动等于需求完成。

| 目标场景 | WorkNerve 提供的目标能力 |
| --- | --- |
| 需求排期变化、部署失败、测试阻塞 | 在业务原位观察进展与相关变化，保留来源和未知状态 |
| Agent 开始处理任务 | 显式绑定业务对象，按权限获得目标、约束、知识和证据 |
| 企业流程、字段、平台不同 | 通过公共 Adapter 与企业知识扩展接入，核实映射并持续纠偏 |
| Agent 产生代码、测试及交付物 | 证据关联回会话、任务与需求，不取代正式验收 |

## 产品路线

**当前优先交付：Connected Perception。** 在单企业、多平台的授权环境中，优先实现需求感知工作台、可信接入、个人感知、业务上下文、DSH 原生 Agent 关联及反馈治理，以真实场景验证为目标。

**第一大版本后续：** 在优先切片反馈基础上继续设计和建设完整任务工作台、系统级 Adapter、动态任务与工作流、Agent 协作及授权执行。这些不是当前切片发布前置，也不是已完成的功能。其他宿主/Agent 接入及多企业并行观察延至第二大版本评估。

完整范围、非目标及阶段边界见 [产品路线](docs/PRODUCT-ROADMAP.md)；发布和试接入遵循 [FR/P2](docs/FIRST-RELEASE-GATES.md) 及产品路线的 EP 条件。

## 软件架构

现行设计采用**六域模块化可信业务核心、四共享内核、单一装配根、受控扩展与 DSH 原生融合**。模块化不等于微服务；独立可信进程仍是待实证的优先运行候选。模型辅助理解与知识演进，正常业务采集、求值与交付资格不依赖模型逐次决策。

| 结构 | 核心职责 |
| --- | --- |
| Adapter / Integration | 采集与映射、制品和实例治理；执行结果先作为候选 |
| Context / Perception | 授权查询、证据与投影；个人观察、影响及变化感知 |
| Binding / Evolution | 原生会话关联、实际活动归因；核实反馈、知识修订及验证 |
| Data / Transaction | 事实、身份、关系、证据与原子提交 |
| Authorization / Reactive | 可信授权、撤权及交付边界；持久失效、依赖与重算 |
| Presentation / DSH integration | 业务观察、交互、宿主适配；不建立第二事实或权限权威 |

完整运行图、依赖 DAG、事务时序、接口契约和失败恢复以 [J06 总体软件设计](docs/architecture/software/README.md#j06) 及 [DD-01～12 直接阅读索引](docs/architecture/software/README.md#领域与共享内核详细设计) 为准。

[逻辑架构及业务数据流图](docs/architecture/README.md) · [Adapter 四平面](docs/architecture/zh/04-adapter-planes.svg) · [业务语义](docs/BUSINESS-SEMANTICS.md) · [领域契约导航](docs/README.md#2-理论专项)

### DSH 双插件装配与渐进接入体验

Phase-1 企业 Adapter 底座将日常消费与接入构建物理拆分为两套职责独立的 DSH 插件（详见 [ADR 0005](docs/adr/0005-enterprise-adapter-foundation-and-workshop.md) 与 [前端认知设计原则](docs/FRONTEND-DESIGN-LANGUAGE.md)）：

- **`@worknerve/dsh-plugin`（精简日常工作台，`packages/dsh-plugin/dist/dsh`）**：承载「需求动态」共享时间地图、统一 Business Context 会话注入、跨平台观察者身份对齐（`subject_viewer_identities`）、从本地目录 / Git 仓库 / 内网 npm 拉取安装与升级零秘密企业连接包（`@worknerve-enterprise/<slug>`）、内网自签名证书（`NODE_EXTRA_CA_CERTS`）诊断恢复、脱敏异常反馈及**顶栏自然语言个人自定义图层**（无需安装工作坊插件，直接用自然语言按数据源、对象类型或状态筛选预览并持久化至本机 SQLite `personal_custom_layers`，按主体严格隔离且撤权即清理），零构建器与编译器冗余。
- **`@worknerve/dsh-workshop-plugin`（可选无头工作坊，`packages/dsh-plugin/dist/dsh-workshop`）**：零 `client.js`、零独立工作坊 GUI 面板；仅在经 SQLite 白名单授权的受信任工作坊 DSH 工作区内按会话动态激活 9 项 `worknerve_workshop_*` 工具、紧凑工作流上下文与 6 项延迟加载技能（普通业务代码工作区零注入），支撑纯 CDP 本地只读探测、Repo-First Git 零秘密源码树同步、独立子进程 Holdout 验证与热安装。
- **Stage A → B → C 渐进体验**：**Stage A**（空态一键进入受信任工作坊完成单锚点 6 步可恢复对话建包，或直达「空间与连接管理」从源拉取团队连接包）→ **Stage B**（免密源自动折叠就绪，多待配源连续登录保持原位稳定不闪跳）→ **Stage C**（首次同步遵循「历史不伪实时」静默基线，仅后续增量计入未读，回归日常时间轴观察、个人图层与原生会话协同）。

### 技术基线

主线基础工程使用 TypeScript、Node 26、SQLite / node:sqlite、pnpm workspace + catalog，并用 Nx 构建、Syncpack 检查依赖。M1 切片使用 Effect 管理运行资源，并以 React 验证浏览器与宿主渲染。部署拓扑与后续宿主承诺仍以现行设计及 H1–5 验收为准。

具体版本、状态、替代条件见 [STRUCTURE §12](docs/architecture/software/STRUCTURE.md) 和 [J04](docs/architecture/software/ENGINEERING.md)。

## 当前进展

| 事项 | 状态 |
| --- | --- |
| 产品方向及主要软件结构 | 正式设计基线 Accepted |
| DD-01～12 | 已有现行分卷和直接索引；F1–F5 已批准，剩余 T-DoD 开放 |
| 正式源码目录 | main 已落位；四个私有 workspace 包、六域四内核 |
| M1 | [阶段验收通过](https://github.com/LordVenatagon/dsh-worknerve/issues/50#issuecomment-7692754908)，基准 `687653a` |
| M2 / M3 | [M2 的 R-101 合成切片](https://github.com/LordVenatagon/dsh-worknerve/issues/49#issuecomment-7719768586)与 [M3 有界合成范围](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7733292129)获验收，原后置项保留 |
| 需求工作台 | 在安装版 DSH Web 的[业务地图](packages/dsh-plugin/README.md#业务地图试用)中，按同一日历查看生命周期、下一节点和交付计划，进入阶段和任务核对证据。可从[迁移复测](packages/dsh-plugin/README.md#从今天的工作判断能否发布)追到修复、交付物和发布依赖。[体验原则](docs/PRODUCT-ROADMAP.md#nextgen-product-principles) · [DD-09](docs/architecture/software/WORKBENCH.md#dd-09) · [P2 验收](docs/FIRST-RELEASE-GATES.md) |
| 当前项目实读 | [GitHub 本机只读入口](packages/dsh-plugin/README.md#github-local)在隔离的安装版 DSH 中核对事项与子项、看板日期和状态、PR 及提交上的 CI。加 `--history` 可查早期记录。已绑定事项的原生会话可核对直接引用该事项的公开 PR。 |
| 会话中的业务变化 | [同一会话再次核对](packages/dsh-plugin/README.md#session-changes)时查看两次改期及依据，区分首次读取、有变化、无新增和证据不足。普通问题与精确 PR 核对分开记录。 |
| 原生会话与同号任务 | 在[本机合成演练](packages/dsh-plugin/README.md#task-trial)里分别关联两个来源的 TASK-209。保持需求版本不变，独立刷新各来源，在地图与同一会话核对断连、恢复、暂缺、改名、换代和归属更正。 |
| 已知平台接入工程 | 在安装版 DSH 的[离线原生会话](packages/dsh-plugin/README.md#workshop)核对三个合成组织的排期来源、流程和字段。补证并明确冻结后，用独立留出验证同一候选，导出制品与报告。只有已有许可覆盖的 Linden 版本可交给成员安装。 |
| 个人接入试用 | 在安装版 DSH Web 的[独立合成环境](packages/dsh-plugin/README.md#cedar-trial)中查验、安装和授权同一份变更台配置，核对两名成员的改期、附件及可选日历，演练升级、回退与重装。 |
| 排期纠偏试用 | 在[隔离的 Cedar 变体](packages/dsh-plugin/README.md#schedule-review)中报告验收日和交付日混淆，核实后隔离旧解释。分开确认修订与恢复读取，在工作台和原绑定会话核对唯一一次正式改期。 |
| 企业制品交接演练 | 将一次[已知平台的新组合](packages/dsh-plugin/README.md#package-trial)用留出样本核对后，交给两名成员分别安装和授权。在 DSH 工作台和关联会话核对同一改期及发布依据。只运行本机合成数据，无生产批准。 |
| 企业 Adapter 底座与无头工作坊（Phase-1） | 开放 `@worknerve/contracts/adapter-sdk` 契约、精简日常插件 + 可选无头工作区隔离工作坊双包拆分、Repo-First Git 零秘密源码树与从源拉取升级、Stage A→B→C 渐进体验及顶栏自然语言个人图层已在本地模拟与隔离 DSH Web 宿主闭环验证。[ADR 0005](docs/adr/0005-enterprise-adapter-foundation-and-workshop.md) · [前端设计语言](docs/FRONTEND-DESIGN-LANGUAGE.md) |
| DSH 宿主 | #50 历史证据覆盖独立浏览器合成 A/B 验证及真实 DSH Web 的合成装配、认证读取与卸载。Electron 专项获批准后置，未运行。[验证记录](docs/reports/WN-M01-FOUNDATION-COVERAGE.md) |
| 平台 SDK / executor、企业接入 | 依各自原有授权与验收门槛推进 |
| 发布 | 尚未发布；#10 独立验收轨继续保持 |

[J04/J05](docs/architecture/software/ENGINEERING.md) 和 [J06](docs/architecture/software/README.md#j06) 定义工程依赖和原验收。按完整场景的业务依赖安排开发，M4、真实接入和发布各依原授权。

## 仓库结构

以下为 main 实际目录（不是未来目录示意）。

```text
packages/
  contracts/          共享契约、NextGen 视图与开放 adapter-sdk 窄契约
  worknerve/src/      可信业务内核
    kernels/          data, transaction, authorization, reactive
    domains/          adapter, context, perception, binding,
                      integration, evolution
    capabilities/     受控能力入口
    composition/      统一装配
    runtime/          运行生命周期
    infrastructure/   基础设施边界
  presentation/       表现层
  dsh-plugin/         DSH 双插件集成（构建产出 dist/dsh 与 dist/dsh-workshop）
    skills/           随 dsh-workshop 分发的 6 项延迟加载工作坊技能
    src/backend/
    src/client/
  adapter-sdk/        受控边界，尚未激活
  adapter-executor/   受控边界，尚未激活
  public-adapters/    受控边界，尚未激活
tests/                新结构、集成与宿主装配测试
docs/                 现行设计、领域契约、ADR、治理及验收
verification/legacy/ 历史验证与独立预期
reference/            协议候选及参考验证
baseline/             冻结基准与原型
```

[产品源码](packages/) · [测试](tests/) · [根工具链](package.json) · [workspace](pnpm-workspace.yaml) · [资产维护说明与历史归档入口](docs/README.md#5-仓库资产与证据维护)

## 开发与贡献

先克隆仓库：

```sh
git clone https://github.com/LordVenatagon/dsh-worknerve.git
cd dsh-worknerve
```

在仓库根目录用 Node 26.15.0 和 pnpm 12.27.0 复现 Windows CI 的基础工程检查。安装使用提交的锁文件，构建先生成测试使用的包产物。[根工具链](package.json) · [锁文件](pnpm-lock.yaml)

```sh
pnpm install --frozen-lockfile
pnpm check:deps
pnpm typecheck
pnpm build --skip-nx-cache
pnpm test
node tests/harness/main.mjs
```

构建后用下列命令生成与线上同源的单文件演示，并用已安装的 Chrome 无头复验桌面和手机操作。输出目录须为空或尚未创建。可直接打开生成的 `index.html`。

```sh
node scripts/pages/build.mjs dist/pages
node tests/pages/verify.mjs dist/pages/index.html
```

[Pages 工作流](.github/workflows/pages.yml)在演示或相关产品源码合入 main 后重新构建，浏览器复验通过才部署到同一地址。`pnpm dev:browser` 仍用于独立的 R-101 基础验证。

构建完成后，可按需单跑 Phase-1 企业 Adapter 能力、双用户隔离与工作区工作坊集成回归，或在已获授权的本机隔离 `DSH_HOME` 中运行双插件 Stage A→B→C 真实 DSH Web 端到端模拟验证（自动清理临时目录，不触碰日常配置）：

```sh
pnpm test:integration
node --test tests/integration/workshop-workspace-scope.test.mjs tests/integration/phase1-enterprise-capabilities.test.mjs tests/integration/phase1-multiuser-and-recovery.test.mjs
```

```powershell
$env:WORKNERVE_DSH_DESKTOP_ROOT = "<本机获准 DSH 安装目录>"
node tests/host/dsh-day1-complete-e2e.mjs
node tests/host/dsh-phase1-ux-flows-e2e.mjs
```

上述检查覆盖仓库内合成基础场景与本地模拟企业拓扑。真实 DSH 宿主探针按单独授权与环境条件运行。正式发布、生产接入与 #10 封存验收各依原有门禁。[DSH 探针入口](packages/dsh-plugin/README.md)

**工程接手顺序：** [产品路线](docs/PRODUCT-ROADMAP.md) → [J06 现行设计](docs/architecture/software/README.md#j06) → 相关 DD / 领域契约 → [J04/J05 工程与验收](docs/architecture/software/ENGINEERING.md) → [AGENTS](AGENTS.md)、[GOV](docs/DEVELOPMENT-GOVERNANCE.md) 与实际获准 [Issue](https://github.com/LordVenatagon/dsh-worknerve/issues)。不需要默认阅读所有历史讨论。

阶段负责人根据实际能力差距安排实现、接手实验或集成验证。独立验证者从原目标通过正式入口复验，维护者决定重大取舍及阶段退出。冻结安装和构建后可单跑 `pnpm test:handover` 复现 M1 合成接手场景。见[阶段治理](docs/DEVELOPMENT-GOVERNANCE.md#31-阶段授权双循环与有界-pr-协作gov-001)和[本轮接手证据](docs/reports/WN-M01-FOUNDATION-COVERAGE.md#2026-12-12--主线合成接手复跑)。

## 历史资产与研究

[保留承诺，改进方案](docs/DEVELOPMENT-GOVERNANCE.md#design-intent)。以真实使用结果检验改进。Atlas、SIM03/04 和参考实现用于对照，原始 oracle 继续独立验证行为。这些资料无法单独证明新架构通过验收。Canonical Protocol 1.0.0-rc.2 仍是现行唯一协议候选，尚未正式冻结；不可另建竞争 Schema。

[协议候选](reference/S1-RC02-05/) · [历史 SIM03/04](verification/legacy/sim03-04/README.md) · [固定复现 checkout](https://github.com/LordVenatagon/dsh-worknerve/tree/e8a00f1a1974cf487de151bd20bf9b2c45d79023) · [原完整介绍与参考回归步骤](https://github.com/LordVenatagon/dsh-worknerve/blob/1a7702656b3b3419ecaa377347fb95896bd50783/README.md) · [市场与技术研究](docs/research/market/README.md)

[贡献指南](CONTRIBUTING.md) · [安全报告](SECURITY.md) · [Apache-2.0 许可证](LICENSE)

## 安全与许可

项目采用 [Apache License 2.0](LICENSE)，适用于项目有权许可的原创及有效授权贡献。第三方材料保留其原许可，未确认权属的历史资产不因本项目许可证自动获得授权。具体范围及待核查事项见 [贡献指南](CONTRIBUTING.md)。目前仍未发布正式产品。不得提交企业私有数据、内部接口、凭据、企业专属 Skill 或私有适配制品。企业适配工程独立维护，个人权限独立；访问真实企业平台、执行写入、对外传输数据及发布均须独立授权。

[开发治理](docs/DEVELOPMENT-GOVERNANCE.md) · [项目自举](docs/SELF-HOSTING.md) · [历史资产完整性](docs/README.md#5-仓库资产与证据维护)
