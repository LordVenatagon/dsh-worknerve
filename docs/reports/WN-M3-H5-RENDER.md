# WorkNerve #69 · M3 高密度日历 Render Lab 有界证据切片 · 实施与验证报告

## 1. 任务、授权、基准与候选状态

- 任务：`WN-M3-H5-RENDER` / [#69](https://github.com/LordVenatagon/dsh-worknerve/issues/69)，父目标 [#2 需求工作台](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。Intake：[issue #69 comment 7730514501](https://github.com/LordVenatagon/dsh-worknerve/issues/69#issuecomment-7730514501)，attempt `m3-h5-render-01`。
- 授权依据：`WN-STAGE-CONTINUE-20261215-r1` 与连续交付规则；只执行本次明确分配的有界 Render Lab 证据切片。执行身份：协调者 `lead` 委派的单一实施写入者 `h5-render-implementer`；未创建子 Agent，未调用 GitHub 写接口，未 push、未建 PR、未合并、未改 main 或其他 worktree/分支，未 rebase/reset/强推。
- 隔离工作区：`D:\itemPerson\dsh-worknerve-wt\m3-h5-render`，分支 `codex/m3-h5-render`。起始基准 `main` = `d3ab861d2b43930716c8cd4a98cd38f1312d0d30`（工作区 clean）。本报告为本地提交；候选 HEAD 为包含本报告的 `git rev-parse HEAD`（见交付回执），未合入 main。
- **状态：review-ready / 有界证据切片候选（非完整 #69 交付）**。本报告只记录实施方自测与原始证据，**不签发独立 PASS、不宣称 #69 全部完成、不选 renderer、不签 P2/FR13 或 M3 阶段/产品验收**。独立复核由未参与实施的新上下文执行。
- **范围声明**：本次只实现并实测一个隔离的、窗口化的 **DOM 文本/标记基线**（Render Lab 独立入口，不是生产 UI，不修改 #68 生产时间轴）。未实现或比较 PixiJS、Canvas、SVG 图层或 Motion 候选，未做依赖准入/R1–R6 审查，未做完整 Atlas 引擎（聚合、标签碰撞闭包、原生手势仲裁、真实 3.6s 注意力动效等），不宣称 #68 生产分页、#62 续页、#64/#65 真实宿主 push/Delta。仅公开合成数据；未接触真实企业平台/凭据/私有数据、真实 DSH 宿主、生产部署/发布、#10 封存域或冻结 Atlas 原件。未新增依赖，未修改 lock/根配置/CI/既有测试或生产源码。

## 2. 变更清单与入口

全部为新增文件（`git status` 中只有这些路径；包 `dist/` 与 `.nx/` 为本地构建/临时输出，均 ignored）：

- `tests/harness/render-lab/fixture.mjs`：冻结合成夹具、命名改期波次、合成授权状态；纯数据、无 DOM/后端/宿主访问。
- `tests/harness/render-lab/oracle.mjs`：独立全量几何 oracle；只导入夹具常量，不导入窗口化代码/React，不做虚拟化。
- `tests/harness/render-lab/layout.ts`：被测窗口化布局（行 O(1) 固定行高窗口 + overscan；行内先算完整事件布局再按区间相交裁剪；缩放/平移公式）。不导入 oracle。
- `tests/harness/render-lab/app.tsx`、`main.tsx`、`index.html`、`style.css`：React DOM 基线实验页；真实可交互窗口化时间轴、可访问文本/焦点/定位、授权清除、合成改期发布、rAF+lag 布局管线、故意故障探针。
- `tests/harness/render-lab/probe.js`：通过 Playwright `addInitScript` 在应用代码前安装的浏览器资源探针（监听器、rAF、timer、Observer 计数；内部 longtask/rAF 帧探针使用原生引用，不计入应用账目）。
- `tests/harness/render-lab/run.mjs`：构建静态产物（已安装 Vite）、Node loopback 静态服务、真实 Chrome（已安装 Playwright channel `chrome`）驱动、oracle 对照、CDP 指标采集、原始 JSON 写出。
- `docs/reports/evidence/WN-M3-H5-RENDER/raw-measurements.json`：本次最终版本实跑归档的原始数据（git blob/LF 口径 265,617 bytes；Windows CRLF worktree 约 275,089 bytes；约 138,873 bytes 序列化；`ok=true`，137 checks，0 failures，10 个正常/对比场景 pass，2 个预期失败变异被检出）。报告数字均从该 JSON 读取；未手工改数、未伪造轨迹。
- `docs/reports/WN-M3-H5-RENDER.md`：本报告。

实际入口：`tests/harness/render-lab/run.mjs` 以 Vite 8.2.4 构建到 `.nx/render-lab-dist`，由 Node HTTP 仅监听 `127.0.0.1` 随机端口提供静态产物；Playwright 打开 `http://127.0.0.1:<port>/`。未改生产 `packages/`、`tests/harness/browser/` 或既有测试。

## 3. 环境与实际运行

从原始 JSON `environment` 读取：`win32` release `10.0.26300`（Windows 11 专业版，x64，20 个逻辑 CPU，主机名 `DESKTOP-LAD2391`）；Node `v26.15.0`；Chrome channel `chrome`，版本 `158.0.8127.109`，**headless**；viewport `1280×900`，`deviceScaleFactor=1`，`locale=zh-CN`，默认 `reducedMotion=no-preference`（reduced 场景单独以 `reducedMotion:'reduce'` 创建上下文）。`@playwright/test` `1.65.2`；Vite `8.2.4`。

最终 Render Lab 实跑：

```text
node tests/harness/render-lab/run.mjs
```

实际结果：exit 0；输出 `[render-lab] ok=true checks=137 failures=0 scenarioPass=geometry500,variant498,zoomAnchorMouse,rescheduleDuringZoom,rapidReverseZoom,revocation,resourcesMountUnmount,motionComparison,reducedMotionKeyboard,rawMeasurements`；两个变异场景 `mutation-start-clip`、`mutation-stale-layout` 以 `expectedToFail:true`、`detected:true` 记录，不计为通过项。运行起止：`2026-12-15T09:55:51.194Z` → `2026-12-15T09:56:56.304Z`（SGT `17:55:51` → `17:56:56`）。全部新增源码 mtime 早于该 JSON；之后未改代码。

既有回归（为提供实际结果而跑；新增目录不被既有测试引用）：

- 前置：本 worktree 的 `packages/*/dist` 初始不存在，直接运行集成/浏览器回归会因 `@worknerve/dsh-plugin/dist/backend.js` 等缺失失败（环境构建前置失败，不是代码回归）。已按包脚本 `node ../../scripts/build.mjs` 直接构建 `packages/{contracts,presentation,dsh-plugin,worknerve}`（等价于 `scripts/build.mjs` 的 esbuild 导出构建；`pnpm`/nx 包装在本会话未输出，未改它们）。构建产物 ignored，不纳入提交。
- `node --test tests/integration/*.test.mjs`：PASS，`tests 391 / pass 391 / fail 0 / cancelled 0 / skipped 0 / todo 0`，exit 0，约 27.6s。
- `node node_modules/@playwright/test/cli.js test --config tests/browser/playwright.config.ts`：PASS，`10 passed (9.1s)`，exit 0（foundation 1、seen 4、timeline 5，均为既有用例，未改动）。

## 4. 夹具与独立 oracle 设计

**冻结合成夹具**（`fixture.mjs`，版本 `render-lab-fixture-v1`，seed `0x0690c0de` = 110149854）：显示域 540 天（`2026-01-01` 起）；date-only 日期 d 映射到显示日单元中心 `u=d+0.5`（视觉约定，不是当地正午，不反写业务日期）。每行 8 个事件，覆盖：
- 主轨 `track 0` 的深层层级 `depth 0..3`（阶段计划、子阶段、深层活动、深层任务、评审门 milestone）；
- 长区间轨 `track 1` 的“长期运行窗口”，跨度 **150–222 天**，确定性地从可视窗口左侧跨入、右侧跨出或同时跨越；
- 次级轨 `track 2` 的实际执行/交付物更新，含 high importance 标记与不同长度；
- 稳定身份 `event.key = <rowId>/<slug>`，行 `R-001..R-500`，固定行高 84px。

500 行 = **4,000 事件**，规范 JSON SHA-256 `d88a0988222e9bb5526c4302e701837dd431e0ba5701cf40db3a47ecfd4c00c9`；498 对照变体 = **3,984 事件**（共享前 498 行，仅少最后两行），SHA-256 `b318c1f21cbb89c1704b57181469c9d50becd3f5fb8dd5c00ad1e6baec27f5b3`。两个哈希在 `fixture` 元数据与 498 场景记录中再次核对。

命名合成授权视图修订（事件 key 不变，只移动业务日期）：
- `wave-defer`（每 3 行：评审门 +6 天、长窗口终点 +21、子阶段终点 +4、阶段终点 +3）：日期变化事件 **659** 个（raw 场景状态与 reduced reschedule 状态均报 659）。
- `move-anchor-wave`（全部行：长窗口起点 +3/终点 +10、评审门 +5、子阶段终点 +3、实际执行起止 +2）：日期变化事件 **2,000** 个。

**独立全量 oracle**（`oracle.mjs`）：对当前行快照与视口参数直接全量扫描所有行×所有事件（4000 条），闭式计算：
- 区间 `left=(startDay+0.5-origin)*pxPerDay-scrollX`，`width=(endDay-startDay)*pxPerDay`；milestone 固定 14px 宽、中心在锚日像素；`y=rowIndex*rowHeight-scrollY+trackTop[track]+depth*step`。
- **必需可见集合** = 行的纵向矩形与 body 相交 且 事件条形 rect 与 `[0,plotWidth]` 水平相交（`x+width>0 && x<plotWidth`）。因此从左侧跨入视口的长区间起点在屏幕外也必须存在；不是“只看起点”。
- 对照：必需事件遗漏、挂载事件不在全量布局、或任一 `x/y/width/height` 与 oracle 差超过 `0.05px` 均 FAIL；另核对必需可见行已挂载、rail 行与 plot 行同窗同 y（0.05px）、可见整数日期刻度中心 `anchorDateX(day)` 与 oracle 一致（0.05px，用于观测日期锚点）。
- 缩放独立预期 `expectedZoom`：`u=origin+(scrollX+anchorX)/s`，`s'=clamp(s*factor,min,max)`，`scrollX'=clamp((u-origin)*s'-anchorX,0,domainDays*s'-plotWidth)`；平移独立预期 `expectedPan`。oracle 与 `layout.ts` 不互相导入，也不共享布局函数。

## 5. 窗口化 DOM 基线、交互与资源探针

- 纵向：固定行高前缀窗口 `firstVisible=floor(scrollY/rowHeight)`、`lastVisibleExclusive=ceil((scrollY+bodyHeight)/rowHeight)`，overscan 前 2 后 4；rail 与 plot 共用同一窗口。
- 横向：**对每个已挂载行先计算完整事件 rect，再按区间相交选择** `right > -96px && left < plotWidth + 96px`；几何本身不裁剪/不修正。这是设计 §4.4“不能证明局部等价就先全行计算再裁剪”的一种落地方案；96px 是固定 lab overscan，不是标签宽度测量/碰撞闭包。
- 缩放/平移：plot 上非被动 `wheel` 监听；`ctrl+wheel` 作为捏合候选，按指针相对 plot 的 `clientX` 计算显示时间锚点；普通滚轮纵/横平移；Shift 横向；DOM `WheelEvent deltaMode=1` 按 16px/行归一；真实鼠标在空白处拖拽平移。无物理触控板/真实设备输入。
- 键盘/可访问性：每个事件为真实 `<button>`，带 `aria-label`（标签+起止日期）、`title`、roving `tabIndex`、`:focus-visible` 轮廓；rail 为 `role=listitem`；状态区 `role=status aria-live=polite`。键盘 `↑/↓` 切换聚焦行并保持挂载与焦点，`+`/`-` 以聚焦事件起始日像素为锚缩放，`PgUp/PgDn` 纵向翻页，`Home` 回到起点。
- 动效/reduced-motion：`matchMedia('(prefers-reduced-motion: reduce)')` 监听（卸载清除）；full 模式下新日期变化事件带 360ms `lab-arrival` 高亮 CSS 动画；reduced 模式通过属性与媒体查询禁用动画/过渡，保持静态文本、颜色、焦点与几何。
- 授权撤权：`revoke()` 同步置未授权、递增 token、取消待提交 rAF、`clearTimeout` 待提交定时器并清空句柄；立刻从 committed 状态移除全部行/事件/刻度，DOM 只留空壳与状态提示；撤权后滚轮/键盘输入不渲染；恢复授权递增 `authGeneration` 并从合法合成 baseline 重新挂载（新视图修订 0，不重放旧合成改期修订；不宣称生产 reauth 语义）。
- 合成改期：`publishReschedule(commandId)` 在浏览器内对当前授权行应用同一命名夹具变化，更新视图修订并用当前请求中的相机变换原子提交新行+几何。
- 旧布局迟到模拟：`?lag=<ms>` 启用模拟慢布局，延迟 `delayMs = lagMs + min(1400, |ln(targetScale/baseScale)| × 900)` 毫秒；较大的尺度变化模拟更重布局，因此旧的重请求可能比新的轻请求更晚完成。每次请求携带 generation token；提交时 token 非最新即丢弃并计 `droppedStaleLayouts`，撤权则取消。**这是实验性延迟模型，不是产品性能模型/SLA**。
- 故意故障探针（只在 URL `fault=` 时启用，用于证明对照非空）：`start-clip` 把横向过滤改为仅检查起点 `left>=0 && left<plotWidth`（模拟经典区间漏项 bug）；`stale-layout` 取消 token fence，允许每个迟到布局都提交（模拟无代次防护的旧布局覆盖）。
- 浏览器探针：包装 `EventTarget.addEventListener/removeEventListener`（window/document/other 活跃计数）、`requestAnimationFrame/cancelAnimationFrame`、`setTimeout/clearTimeout`、`setInterval/clearInterval`、`ResizeObserver/IntersectionObserver/MutationObserver/PerformanceObserver` 构造/observe/disconnect 计数；内部帧探针用捕获的原生 rAF 记录时间戳与间隔，内部 longtask `PerformanceObserver` 使用原生引用。CDP `Performance.enable` + `Performance.getMetrics`、`Memory.getDOMCounters` 提供渲染主线程计数与 JS 堆/DOM 计数器。探针是 JS shim，只能观察经 JS 标准入口的调用；基线包含 Playwright/浏览器/React root 自身的监听器与一个基线 MutationObserver，因此资源断言是**回到基线/无增长**，不是绝对零。

## 6. 实际结果（均取自 raw-measurements.json）

### 6.1 几何、长区间跨入、输入变体（`geometry500` PASS）

| 检查点 | oracle 必需事件（必需行） | DOM 挂载行 / 事件 | 关键观察 |
| --- | --- | --- | --- |
| 初始 500 行冷挂载 | 3（1 行） | 12 / 9 | 长区间 crossing 3（全部从右侧跨出）；无遗漏/错位；日期刻度通过；挂载远少于 500 行/4000 事件 |
| 模拟触控板像素滚轮纵向 5 步 `240,180,320,260,400px` | 3 | 14 / 6 | 每步 `scrollY` 与独立 `expectedPan` 一致（最终纵向 1400px；该视角行较稀疏） |
| 横向 `deltaX=1300` 后 | **48（8 行）** | 14 / 108 | 长区间 crossing **7**：左侧跨入 4、右侧跨出 3、同时跨越视口两侧 1；区间相交过滤保留长区间，0 遗漏/0 错位/刻度通过 |
| DOM 合成 `WheelEvent` `deltaMode=1, deltaY=3` | 51 | 14 / 108 | 归一为 48px，`scrollY` 1400→1448，与独立 `expectedPan` 一致（合成 DOM 事件，非硬件输入） |
| 真实鼠标空白拖拽 `dx=-140,dy=-190`（起点 673,665） | 48 | 14 / 103 | `scrollX 1300→1440`、`scrollY 1448→1638`，与独立预期一致；几何通过 |

初始/稀疏视角仅有少量事件，但中间/稠密视角（横向 1300px 后）覆盖 48–51 个必需可见事件和 7–8 个跨窗长区间。**未出现窗口化漏项、错位或长区间消失**；`geometry500` 最终 `domCounts {mountedRows:14,mountedEvents:103,totalRows:500,totalEvents:4000}`。

`variant498` PASS：498 行 / 3984 事件摘要与 500 变体一致；初始挂载 12 行/9 事件、必需 3；横移 +1200px 后挂载 12 行/87 事件、必需 51；几何/刻度通过。

### 6.2 缩放锚点（鼠标模拟捏合，`zoomAnchorMouse` PASS）

指针相对 plot `plotX=474`（plot 宽 1074px，锚点连续显示时间 `u=322.5454545`，对应日期 322），初始日期刻度 `x=473.75`。使用真实 CDP `mouseWheel` + `ctrl` 修饰符（模拟捏合候选）：

| 步骤 | 尺度 `px/day` | 锚日刻度 x（前→后） | 漂移 px | DOM 几何 |
| --- | --- | --- | --- | --- |
| `deltaY=-100` 放大 | 5.5 → 14.9505500565 | 473.75 → 473.3125 | -0.4375 | PASS（挂载 12 行 / 43 事件；必需长区间 crossing 7） |
| `deltaY=+70` 反向缩小 | 14.9505500565 → 7.4242234417 | 473.75 → 473.65625 | -0.09375 | PASS（12 / 66；crossing 7） |
| `deltaY=-35` 再放大 | 7.4242234417 → 10.5354745596 | 473.75 → 473.515625 | -0.234375 | PASS（12 / 49；crossing 7） |

每步实际变换（scale/scrollX）与独立 `expectedZoom` 在 `1e-3` 内一致，均在非钳制状态；日期刻度中心保持在同一指针附近（漂移来自指针锚定在连续时间 `u=322.545`，而非整日中心 `322.5`，以及 DOM 刻度 1/64px 子像素量化；均 ≤0.44px，阈值 0.75px）。几何/必需行/刻度对照均通过。

### 6.3 缩放中改期仍保留日期锚点（键盘 + 合成修订，`rescheduleDuringZoom` PASS）

页面 `?lag=300`；先真实键盘聚焦可见评审门 `R-001/gate`（起始日 255，锚点像素 `105.25`，与刻度 x 一致）。真实 `+` 键发起缩放（因子 `e^0.35`，预期 scale `5.5→7.8048715173`、`scrollX→1888.8946726607`），在旧布局仍 pending 时发布 `move-anchor-wave`：
- `pendingAtPublish=true`；提交前 `appliedLayouts=1, rowsRevision=0`，提交后 `appliedLayouts=2, rowsRevision=1`；`droppedStaleLayouts 0→1`（旧缩放布局被 token 拒绝）。
- 最终变换 `pxPerDay=7.804871517262914, scrollX=1888.8946726606744` 与独立 `expectedZoom` 完全一致；额外等待 320ms 后仍稳定（无迟到覆盖）。
- 锚日期 255 的刻度 x **105.25 → 105.25，漂移 0px**；新行快照下 `R-001/gate` 从旧位置移动到新业务日期（预期位移 `5×7.8048715=39.0244px`，DOM 观测 `39.0156px`，差为子像素量化）；没有冻结在旧日期位置。
- 改期后新行快照 oracle 对照：PASS，必需 40 事件，挂载 12 行/67 事件，0 遗漏/0 错位；预期行快照 SHA-256 记录在 raw 场景 `expectedRowsDigest`。

结论（仅此合成路径）：缩放锚点与改期后的新业务日期可同时正确提交；旧布局迟到被拒绝，不覆盖最新行或相机。

### 6.4 快速反向缩放与旧布局迟到（正常 `rapidReverseZoom` PASS；故障 `mutation-stale-layout` 检出）

页面 `?lag=220`；同一指针（plot `x≈0.58×宽`）快速连续真实 CDP ctrl+wheel `deltaY = -120, -100, +150, +80`（放大、继续放大、反向缩小、继续缩小）。模拟慢布局延迟见 §5；raw `layoutRequests`：

| 请求 token | 目标 scale | delayMs | 性质 |
| --- | --- | --- | --- |
| 2 | 18.2606430751 | 1300 | 早期放大（旧） |
| 3 | 24（钳制） | 1546 | 早期放大（旧） |
| 4 | 5.3551238436 | 244 | 反向缩小（旧） |
| 5 | 2.4062122493 | 964 | 最终方向 |

正常实现：最终 committed 变换与独立逐步 `expectedZoom` 一致（`pxPerDay=2.4062122493472895, scrollX=225.0493833641218`，初始 5.5/1300）；`appliedLayouts 1→2`（仅最终布局提交）；`droppedStaleLayouts 0→2`（快照时刻已拒绝的旧 token；更晚到期的旧定时器在额外等待窗口后仍被拒绝，随后几何读取时 final `droppedStaleLayouts=3`，两者时点不同但均拒绝旧布局）；额外等待 300ms 后 transform/applied/DOM 不变（`stableAfterExtraWindow=true`）；oracle 在期望最终布局下几何 PASS：必需 61 事件，挂载 12 行/96 事件，0 遗漏/0 错位。

故障变异 `fault=stale-layout`（禁用 token fence）：`expectedToFail=true`、**`detected=true`**；4 个布局全部提交（`appliedLayouts 1→5`，`droppedStaleAfter=0`）；旧的重请求最后覆盖最终相机，最终 committed 为 `pxPerDay=24, scrollX=7727.90909090909`，而独立期望为 `pxPerDay=2.4062122493472895, scrollX=225.0493833641218`；在期望最终布局下与 DOM 对照 `geometryPass=false`、**30 个错位**；首个反例 `R-002/long`：DOM `x=252.078125,width=3888` vs oracle `x=575.01618954,width=389.80638439`。证明旧布局迟到若没有代次防护会造成可见错位，且本对照能检出。

### 6.5 窗口化漏项反例（故障 `mutation-start-clip` 检出）

`fault=start-clip` + 横移 1300px：`expectedToFail=true`、**`detected=true`**；oracle 必需 52 事件（8 行），DOM 仅挂载 12 行/66 事件；`geometryPass=false`、**缺失必需 5 个事件，其中 4 个为长区间**；`missingLong` / `firstMissing` 给出 `R-001/long, R-001/phase, R-004/long, R-005/long, R-007/long`（mismatchCount=0，纯漏项）。对照：正常实现同操作形态（见 §6.1/6.2 的横移/缩放视角）必需长区间全部存在。回退方案：若横向局部裁剪不能证明等价，保留本实现的“行内先全量算再按区间相交裁剪”；纵向若窗口有遗漏则扩大/取消纵向窗口或退回全量行挂载后再测量（本切片未触发正常实现的漏项）。若监听器/资源违反未来确认的 P2 预算，回退候选是修复生命周期/收窄 overscan，而不是降级产品语义或自行宣布 renderer 胜出。

### 6.6 撤权清除与恢复（`revocation` PASS）

页面 `?lag=220`；先真实鼠标点击“发布改期 A”，等待提交并对改期后 659 个变化事件的新行快照做 oracle 几何对照通过；随后对 plot 发起延迟缩放（pending 中）并调用 `revoke()`：
- `revokeResult {ok:true, cancelledPendingTimers:1}`；`pendingBeforeRevoke=true`；撤权时 `appliedLayouts=1`。
- 撤权后快照：`authorized=false, rowsCount=0, rowsRevision=-1`；DOM：`events=0, rows=0, railRows=0, ticks=0, layers=0, canvas=0, svg=0, rowIdLikeTextCount=0, eventRowTextCount=0`；状态文本“已撤权：旧图层、行、文本与待提交布局已立即清除”。没有旧内容残留。
- 等待超过 lag（360ms）：`authorized=false, appliedLayouts=1, events=0, rows=0`，旧 pending 未复活；撤权期间继续发送 ctrl+wheel/普通滚轮/键盘 `+`：`appliedLayouts=1, events=0, rows=0`，输入不产生内容。
- 真实鼠标点击“恢复授权”：`authorized=true, authGeneration 1→2, rowsRevision=0`，相机回到默认 `pxPerDay=5.5, scrollX=0, scrollY=0`；从全新 500 行合成 baseline 重新挂载，oracle 几何 PASS。说明（仅 lab）：恢复授权不重放先前合成修订；不宣称生产 reauth/权限重放语义。

### 6.7 重复挂载/卸载资源（`resourcesMountUnmount` PASS；但见 §7 CDP DOM 计数残余）

页面 `?lag=180`；20 个周期，每周期：真实鼠标点击“挂载实验”→ 发起一次延迟 ctrl+wheel 缩放（deltaY=-60）→ 真实鼠标点击“卸载实验”→ 等 90ms → 探针快照。基线（未挂载）与第 20 周期后最终快照：

| 计数 | 基线 | 最终（20 周期后） | 观察 |
| --- | --- | --- | --- |
| 活跃监听器 window / document / other / total | 13 / 1 / 142 / 156 | 13 / 1 / 142 / 156 | delta 全 0；20 个周期每周期快照均为 156（window 13 / other 142）无增长 |
| rAF requested / fired / pending | 0 / 0 / 0 | 60 / 60 / 0（归档次） | rAF 请求含应用/框架/探针调度，不是固定每周期 3 个；独立复跑观察到 requested/fired 35/35、逐周期约 1–4 次，pending 均 0；不变量为回基线/无 pending，不用固定请求数作断言 |
| timeout scheduled / fired / cleared / pending | 0 / 0 / 0 / 0 | 20 / 0 / 20 / 0 | 每周期 1 个延迟布局定时器被卸载清除；无 pending |
| interval scheduled / active | 0 / 0 | 0 / 0 | 未使用 |
| ResizeObserver constructed / active / observe / disconnect | 0 / 0 / 0 / 0 | 20 / 0 / 20 / 20 | 应用自有 observer 全部断开，无活跃 |
| Intersection/Performance observer active | 0 / 0 | 0 / 0 | 无增长 |
| Mutation observer active（非应用基线） | 1 | 1 | 基线已存在 1 个，保持不变（未归因于应用；非应用自有） |
| 存活 DOM 元素总数（`querySelectorAll('*')`） | 18 | 18 | 回到基线；卸载后 events/rows/railRows/ticks=0，事件文本计数 0 |

基线监听器包含 `__playwright_global_listeners_check__`、鼠标/指针/触摸等 Playwright 与浏览器/框架注入监听器，故不是“应用只注册 13 个”，而是**经卸载回到完全相同基线、20 周期无累计增长**。探针观察不到绕过 JS 标准入口的原生内部 handler；`MutationObserver` 基线 1 个非应用所有，未做归因，未宣称为应用泄漏或非泄漏。

### 6.8 reduced-motion、键盘、鼠标改期路径（`reducedMotionKeyboard` 与 `motionComparison` PASS）

- reduced-motion 上下文：`motionMode=reduced`、`reducedMotion=true`、DOM `data-motion=reduced`；首事件 computed `animationName=none, transitionDuration=0s`；初始几何 PASS（挂载 12 行/93 事件）。
- 键盘 `+`：真实聚焦 `R-001/gate`（锚日 255，刻度 x 105.25）；实际变换 scale `5.5→7.804871517262914, scrollX→1888.8946726606744`，与独立预期一致；刻度 x `105.25→105.25`（锚定聚焦起始日）；几何 PASS。键盘 `-`：实际 scale `5.499999999999999, scrollX=1299.9999999999998`，与独立预期一致；几何 PASS。
- `ArrowDown`：真实 DOM 焦点从 `R-001` 行移到下一行事件 `R-002/long`（`focused=true`，快照 `focusedKey` 同步），行仍挂载（12 行），几何 PASS。`PageDown`：纵向翻页后挂载 14 行，几何 PASS。
- reduced 下真实鼠标点击“发布改期 A”：659 事件日期变化，新事件类 `event-arrival` 存在但 computed `animationName=none, transitionDuration=0s, runningAnimations=0, motionAttr=reduced`；几何 PASS；状态区播报合成改期/视图修订 1。
- full-motion 对照页：同一改期后 `.event-arrival`（`R-001/long`）computed `animationName=lab-arrival`、`runningAnimations=16`、`motionAttr=full`；几何 PASS。仅比较 lab 的到达高亮；未实现/未声称 Atlas 完整注意力动效或 A01–A06 验收。

### 6.9 原始帧/资源测量（`rawMeasurements` PASS；描述性数据，无阈值/SLA）

协议：**冷运行 3 次**（每次新 browser context + 新页面 + 首次挂载）；**热运行 3 次**（同一页面先前卸载/重挂载后的挂载；同一页累计）。每个 run：真实 CDP 鼠标滚轮脚本 36 步纵向像素滚轮（deltaY 循环 `90,140,180,120,220,160px`，间隔 12ms）+ 6 步 ctrl+wheel 缩放候选（在 `i%6==2` 时交替 `-70/+55px`，间隔 22ms），共 42 步；内部帧探针覆盖脚本循环 + 90ms 尾部。原始每个 rAF 时间戳/间隔、longtask 列表、CDP 全量指标 before/after/delta 均在 raw JSON 的 `scenarios.rawMeasurements.runs`。

| run | rAF 帧数 / 间隔数 | 时长 ms | 间隔 min / p50 / mean / p95 / max ms | >50ms / >100ms | longtask 支持/条数 | 最终几何 |
| --- | --- | --- | --- | --- | --- | --- |
| cold 1 | 113 / 112 | 2216.6 | 17.7 / 19.7 / 19.7179 / 20.9 / 30.8 | 0 / 0 | true / 0 | PASS（14 行挂载/4 事件/必需 2） |
| cold 2 | 115 / 114 | 2229.5 | 17.8 / 19.5 / 19.5123 / 20.8 / 29.0 | 0 / 0 | true / 0 | PASS（14 / 4 / 必需 2） |
| cold 3 | 113 / 112 | 2203.7 | 17.5 / 19.6 / 19.6277 / 20.9 / 21.8 | 0 / 0 | true / 0 | PASS（14 / 4 / 必需 2） |
| warm 1 | 114 / 113 | 2206.9 | 17.7 / 19.6 / 19.5451 / 20.9 / 30.1 | 0 / 0 | true / 0 | PASS（14 / 4 / 必需 2） |
| warm 2 | 112 / 111 | 2203.0 | 17.9 / 19.7 / 19.7394 / 21.5 / 22.3 | 0 / 0 | true / 0 | PASS（14 / 4 / 必需 2） |
| warm 3 | 112 / 111 | 2215.1 | 17.6 / 19.8 / 19.8477 / 21.3 / 24.1 | 0 / 0 | true / 0 | PASS（14 / 4 / 必需 2） |

所有 run 最终挂载行 `R-064..R-077`、挂载事件 4、oracle 必需事件 2（`requiredLongCrossingRight=2`），变换 `scale=8.625717020195928, scrollX=329.62106758429786, scrollY=5460`，覆盖 100% 必需事件、0 遗漏/错位。**测量脚本尾部视角较稀疏（仅 4 个挂载事件）**，因此上述帧间隔仅描述该脚本化滚动/缩放负载，不代表稠密视角或产品帧率；稠密正确性证据见 §6.1–6.3。**跨复跑方差提示（独立复核观察）**：功能/几何/资源计数稳定，但 headless 调度下帧时序显著波动（独立复跑约 160Hz：帧数 229–238、duration 1426.7–1485.7ms、p50 6.2–6.3ms、p95 6.3–6.4ms、max 6.4–11.972ms；TaskΔ 0.1082–0.1884s；归档约 50Hz：p50 19.5–19.8ms、TaskΔ 0.2312–0.2610s）；上表 committed 数值仅为该次归档，不代表稳定基线；两者均无 >50ms 条目/longtask，不据此宣称无卡顿/满足任何预算。

CDP `Performance.getMetrics` 每个 run 的 before→after 增量（原始数值单位由 CDP 定义；Task/Script/Layout/Recalc 为秒）：

| run | TaskDuration Δs | ScriptDuration Δs | LayoutDuration Δs | RecalcStyleDuration Δs | LayoutCount Δ | RecalcStyleCount Δ | JSHeapUsedSize Δ(bytes) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| cold 1 | 0.2452 | 0.0818 | 0.0229 | 0.0175 | 42 | 42 | +1,684,812 |
| cold 2 | 0.2409 | 0.0852 | 0.0214 | 0.0170 | 42 | 42 | +1,686,160 |
| cold 3 | 0.2484 | 0.0894 | 0.0220 | 0.0174 | 42 | 42 | +1,667,320 |
| warm 1 | 0.2312 | 0.0769 | 0.0213 | 0.0173 | 42 | 42 | +1,686,812 |
| warm 2 | 0.2461 | 0.0709 | 0.0247 | 0.0208 | 42 | 42 | -1,594,764 |
| warm 3 | 0.2610 | 0.0792 | 0.0266 | 0.0222 | 42 | 42 | +5,252,772 |

- rAF 计数：`probe.raf.requested` 是应用/框架/探针包装账目的合计（内部帧探针使用捕获的 nativeRAF，不计入该包装账目），不是“探针本身每 run 8 帧”的不变量。归档次六次 run 为 8/8/8/8/16/24（warm 同页累计 8→16→24）；独立复跑为 6/6/6/6/14/20，随运行/调度变化；pending 始终 0。脚本期间无 setTimeout/setInterval 调度。应用布局的 rAF 请求数不等于挂载行数或 FPS；本报告未用挂载数估算帧率。
- longtask 在 6 个 run 中支持但 0 条（>50ms 条目未出现）；这不等同于无卡顿或满足任何预算。
- **CPU 使用率 %：NOT MEASURED**（仅 CDP 渲染主线程 Task/Script/Layout/Recalc 时长）；**OS RSS：NOT MEASURED**（仅 JS 堆 gauge）；**GPU/VRAM/GPU 时间：NOT MEASURED**（headless 未录制 GPU trace）；**布局/绘制失效范围：NOT MEASURED**（仅 LayoutCount/RecalcStyleCount 计数，未做 trace/DOM 失效归因）。P50/P95 等均为原始描述性统计，**无自定 SLA/帧率目标/P2 预算阈值，不宣布 renderer 胜出**。

## 7. 已知失败反例、诚实观察与回退

- 正常实现最终 Render Lab 套件：**0 FAIL**（137 checks 全过；10 正常场景 pass，2 故意变异按预期失败并被检出）。未发现正常路径的窗口化漏项、缩放锚点丢失、改期错位、撤权残留或探针活跃监听器/rAF pending/timer/ResizeObserver 增长；这不等于 CDP DOM 节点/事件监听器计数不增长（见下条残余观察）。
- 故意故障反例（均由 oracle/断言实际检出，见 §6.4–6.5）：`start-clip` 漏 5 个必需事件（4 个长区间）；`stale-layout` 最终相机被旧布局覆盖，错误像素 30 个几何错位。回退：保持全行布局再区间裁剪；保持 token fence/撤权取消；若未来资源预算失败，优先修生命周期/收窄缓存并重测，不降低语义或自行换 renderer。
- **资源残余观察（未归因，需独立复核）**：同一页面 warm 运行的 CDP `Memory.getDOMCounters` 显示 `nodes` 在 mounted 状态下 cold/warm 每次 after 为 1630（cold1、cold2、cold3、warm1 各自 before 429 / after 1630），warm2 before 2003 / after 3204，warm3 before 3577 / after 4778；`jsEventListeners` after 为 548→925→1302。live DOM（`querySelectorAll('*')`）在 `resourcesMountUnmount` 的 20 次卸载后回到基线 18，探针活跃 window/document/other 监听器也回到基线；因此 CDP 计数增加可能来自 detached DOM 等待 GC 或框架保留，**本切片未根因定位，不能据此宣称长时间运行无内存/DOM 泄漏**。回退/下一步：长时 soak + heap snapshot/CDP detached 归因，或在独立复核要求下先修再扩展测量。
- 测量脚本尾部视角稀疏（§6.9），不能代表高密度下的帧分布；独立复核可用不同滚动脚本/更稠密视角复跑（`run.mjs` 的脚本为固定版本，原始间隔均已保留）。
- 既有集成/浏览器首次因包 `dist` 未构建而失败，已通过直接构建包后全量重跑通过（391/391、10/10）；非候选引入的回归。

## 8. 未测 / 剩余项（完整 #69 三条验收均未全部关闭）

- **未实现/未比较候选图形路径**：无 PixiJS、Canvas 2D、SVG 图层、Motion 候选；未做 R1–R6 依赖/许可/源码审查与新包准入；未比较总成本/维护/宿主兼容；未选 renderer。无 GPU、无真实 DSH 宿主并发/持续 Agent 输出/长时稳定性测量。
- **未完成 #69 全量验收**：无完整 P2/T/N/A/I/P/Q 全量；未确认量化阈值（P-01..P-04 等保持原样/阈值另确认）；无完整 Atlas 引擎（聚合、碰撞闭包、真实 label 测量、语义缩放、手势仲裁、原生惯性、进入/返回、主题/窄屏/Inspector）；lab 动画仅到达高亮，未做 3.6s 注意力/峰静/风险独立/seen 等 A01–A06；无完整 reduced-motion 产品动效验收。
- **设备与宿主**：物理触控板/真实鼠标硬件轨迹未测（仅 CDP `mouseWheel` 像素/ctrl 模拟与合成 DOM `WheelEvent`）；真实 touch 设备、DPR>1、高刷屏、Windows 物理手势、跨浏览器兼容未测；真实 DSH 宿主/managed R-101 浏览器端到端/真实 SSE/Delta/push 未测；`#68` 生产时间轴仅 ≤10 条，#62 续页/分页明确后置，本 lab 的 500 行独立合成视图**不宣称**已消费 #62 分页或改进 #68 生产 UI。
- **资源/性能方法**：未测 OS CPU%、RSS、GPU；未做 CDP trace 的布局/绘制失效范围或 Paint 归因；仅 20 次挂载/卸载与约 2.2s 脚本，无长时间 soak、无压力并发；warm CDP detached 计数增长未归因（§7）；探针为 JS shim，无法覆盖原生内部监听器。
- **保密与安全边界**：仅合成公开数据；未接企业/真实凭据/生产部署/发布；不改冻结 Atlas、#10 或根配置。真实 reauth 不重放旧合成修订只是 lab 简化，不构成生产权限验收。
- 状态：`#69` 保持 Open/未完成；本切片不签工程/阶段/产品验收，不签 P2/FR13；下一步由 `lead` 安排独立复核与后续范围。

## 9. 复跑与证据位置

- 原始证据（已提交）：`docs/reports/evidence/WN-M3-H5-RENDER/raw-measurements.json`（`ok=true`、`checks=137`、`failures=[]`；`scenarios` 12 键；`finishedAt=2026-12-15T09:56:56.304Z`）。
- 重跑（在本 worktree 根目录，无需新增依赖；会重建 `.nx/render-lab-dist` 并覆盖证据 JSON）：`node tests/harness/render-lab/run.mjs`。可选 `--out <path>`、`--cold <n>`、`--warm <n>`、`--cycles <n>`、`--only <name,...>`；临时构建/日志在 ignored 的 `.nx/`（本次调试临时文件 `.nx/render-lab/*.json`、`.nx/render-lab/*.log` 未提交；正式原始数据仅归档于上方证据路径）。运行约需 60–80s（含 20 周期资源场景约 36s、冷热测量约 15s、构建数秒）；本环境 Chrome/Playwright/Vite 已安装且可用。
- 既有回归：`node --test tests/integration/*.test.mjs`（391/391）；`node node_modules/@playwright/test/cli.js test --config tests/browser/playwright.config.ts`（10/10）。若包 `dist/` 不存在，先在相应 `packages/*` 运行 `node ../../scripts/build.mjs`（本次已如此构建 ignored dist）。
- 报告中的 PASS 只表示上述合成 lab 场景的自动化断言通过；**不代表独立复核 PASS、#69 完整验收或任何发布/阶段/产品验收**。
