# DSH integration

Follow an authorized source change through processing, persistence and notification to the consuming view. Backend prerequisites can come first. The [first usable workbench](../../docs/PRODUCT-ROADMAP.md#dsh-first) must let a user open the shared calendar inside DSH, inspect a requirement and understand a reschedule. The [temporary Web probe](../../tests/host/fixtures/dsh-foundation-client.ts) only reads a fixture. A passing probe and a separate browser test do not establish that a user can complete that workflow inside DSH.

The private workspace package `@worknerve/dsh-plugin` has separate ESM entry points. `@worknerve/dsh-plugin/backend` assembles the local runtime and exposes the structure probe, snapshot decoder, and the additive recovery gate policy (`evaluateRecoveryGate`, `admitAtGate`, `RECOVERY_GATE_VERSION`) through the public core entry point. Pass `recovery: { mode: 'fail-closed' }` to `createManagedBackendRuntime` for persisted fail-closed restore admission; omitting it keeps legacy behavior. `@worknerve/dsh-plugin/client` uses contracts and presentation to render requirement views. Run the [root workspace checks](../../README.en.md) to install from the committed lockfile and build the package outputs before testing.

The host probes live in [`tests/host`](../../tests/host/). From the workspace root, run them after building and set `WORKNERVE_DSH_DESKTOP_ROOT` to a separately authorized Windows DSH installation. `pnpm test:host` exercises backend loading and cleanup. `pnpm test:host:client` assembles a temporary test plugin for DSH Web and drives the Web UI in Chrome. Both probes use synthetic fixtures.

The #50 record for DSH Web 0.2.2-rc.5 covers frontend and backend loading, authenticated fixture reads, anonymous denial and unload. Electron-specific validation was approved for deferral and has not run. Host identity binding, IPC, production registration, execution and delivery follow H1/H2 and J02-G. [Host verification record](../../docs/reports/WN-M01-FOUNDATION-COVERAGE.md)

<a id="github-local"></a>
## 在本机核对当前 GitHub 项目

只适用于 [#5 本次已授权的账号和仓库](https://github.com/LordVenatagon/dsh-worknerve/issues/5#issuecomment-7881530188)。Windows 上需要既有 GitHub CLI 登录，程序位于 `C:\Program Files\GitHub CLI\gh.exe`，当前用户须是 `LordVenatagon` 且能读取自己的 Project #1。无需输入凭据。请勿为试用提高账号权限。宿主与浏览器不接收账号凭据。

从仓库根目录运行。安装目录按本机实际路径填写。首次使用请先执行 `pnpm.cmd install --frozen-lockfile`。

先构建，再按需要选择一个入口。默认轻量读取适合日常复查。核对早期记录时，在同一命令后加 `--history`。

```powershell
$env:WORKNERVE_DSH_DESKTOP_ROOT = 'D:\tools\dsh'
pnpm.cmd build
node.exe scripts/trial-dsh-workbench.mjs --github
```

```powershell
node.exe scripts/trial-dsh-workbench.mjs --github --history
```

1. 在本机打开终端给出的 DSH Web 地址，点「继续」。地址含本机访问能力，请勿分享。只使用启动器创建的独立工作区。未授权时「需求动态」不显示业务内容。
2. 确认读取范围后在启动终端输入 `authorize`。看到 `GitHub actions` 表示首批事项和字段已核对，随后还会核对运行记录。初次读取可以先打开「需求动态」，已在该页请点「重新连接并读取」。重启后的第一次读取请等 `updated` 或 `unchanged` 再重连。
3. 用 `#2` 精确定位事项，或按标题、提交 SHA、关闭原因搜索。在事项详情中区分原生状态、Project 字段、子项和历史关系。历史窗口内，从 #2 打开 PR #116，能看到它关闭未合入。首行还引用了 PR #108。可以继续查看，再逐级返回。打开 PR #138 分别核对头提交的 `pull_request`、合入提交的 `push` 和同提交其他触发。点击「来源与权限」核对范围，展开「核对来源标识」查看原生依据。
4. 先在隔离的 DSH 选择一个会话。在 #2 详情点「关联会话」「关联并设为主目标」，核对后确认。回到会话，普通提问返回该事项的公开摘要。最多列出 3 个有直接引用的 PR，按更新时间兼顾近期失败和未核实的检查。在同一会话单独输入 `核对 PR #138` 可看此 PR 的状态、完整 SHA 和各自的检查统计。仅支持这一精确句式，数字换为相应 PR 编号。未读到直接首行引用或超出窗口时不给明细。历史引用、子项和 PR 之间的引用不传递会话权限。从「业务关联」可回到原事项。离线接收器不调用远程模型，无法刷新来源，只读本次授权快照。
5. 在终端输入 `refresh` 取最新观察，`status` 查看本机授权。读取串行执行，短时间重复请求会限流。工作台订阅已提交变化。看板首次日期或缺失日期不计算为改期。仅比较同一授权及字段的两个已知值，本机最多显示最近 128 条仍可读的变化，只能确认两次观察之间发生过变化。
6. 输入 `revoke` 或点「撤销授权」会立即取消在途读取并关闭工作台与后续会话读取。距上一次成功核对满 10 分钟即锁定，退出和离线时间也计入。到期后返回的读取结果无效。内容相同的成功核对会延长授权并更新下次比较的起点，不新增业务版本。到期、撤权或发现本机时钟回退后，需要重新授权并绑定目标，改期比较从新的核对开始。远端权限变化在下一次核对时识别，没有远端实时撤销通知。已交付的本机会话历史不随撤权删除。输入 `q` 停止并清理本次自动创建的临时目录。

**保留本地状态。** 如需重启对照，首次启动时在命令后追加 `--state "$env:LOCALAPPDATA\WorkNerve\github-review"`，选择仅自己能访问的空目录。历史模式请另用空目录，例如 `--state "$env:LOCALAPPDATA\WorkNerve\github-history"`。两种模式不共用状态。重启时用同一命令和目录，再次输入 `authorize`。请保护此目录中的 SQLite、工作区和会话文件，它们可能包含私有内容。禁止上传、同步到网盘、存入仓库或把页面和日志传给外部服务。未指定状态目录时默认使用一次性临时状态。

**读取窗口与限制**

| 入口 | 事项 | PR |
| --- | --- | --- |
| `--github` | 最多 100 条开放事项、#2 及其原生子项。同一授权内跟踪已见事项，只继续读取最近 100 条关闭记录中能核实身份的事项。总量上限 151 条 | 最近更新的 12 个 |
| `--github --history` | 最近更新的 200 条开放或关闭事项，另含 #2 及其原生子项 | 最近更新的 240 个 |

两种入口都先查编号和原生 ID，跳过 #10、#21、#33 再读明细。#2 的子项最多 50 个，#4 保留历史标识。看板只读取已匹配到本仓库这些 Issue 的计划与实际起止日期、Status、Execution、Stage、Health。归档记录单独标注。看板记录或日期缺失时保留未知。窗口按更新时间选取，分页缺失、账号变更、身份不匹配或已跟踪事项无法再核实，会关闭读取。

从 PR 正文第一行开头连续识别本仓库的 `Refs #N`。多项可用 `·`、`,` 或 `;` 分开，每项都需写明 `Refs`。遇到说明、链接或省略 `Refs` 的编号就停止。引文、代码块和注释中的编号不建立关联。保留每个已核实对象的类型。按准确提交分批核对检查套件。整批临时读取失败时先核对其他批次，再重试原批次，每批最多重试一次，整轮最多重试两批。只有单个提交的套件缺失或不完整时才逐个按 SHA 回查，每个 SHA 最多两页。批次重试和逐页回查合计最多 24 次请求。

整轮仍限 150 秒，最后必须重新核实身份、字段和事项及 PR 版本。接近时限时会提前停止检查读取，未核实的提交显示「未知」或「未核实」，其余已核实的记录可继续查看。已完成精确回查但没有匹配运行时显示「未观测」。撤权、超时或最终复核失败会关闭读取。检查套件显示核对时的工作流名称，REST 记录显示运行时记录的名称。核对同一工作流请用原生 ID。CI 成功、PR 合入、事项关闭与人工验收分别判断。本入口展示本次观察到的记录，无法重建窗口外事件、完整评审或历史权限。

**本机复跑。** 先设置以上安装目录并构建。仅在已获授权的本机运行 `node.exe tests/host/dsh-github.mjs --confirm-read`。历史模式使用 `node.exe tests/host/dsh-github.mjs --confirm-read --history`，会核对上述直接和间接引用样本。两条命令分别同意对应范围的真实读取，使用临时安装版 DSH、无头 Chrome 和本地离线会话。程序仅输出检查阶段、耗时和通过或失败。常规 `pnpm.cmd test` 使用独立构造的数据，不请求 GitHub。

## DSH Web requirements workbench (#106)

`pnpm build` also emits a self-contained DSH Loader package at `packages/dsh-plugin/dist/dsh` from the formal product sources `src/backend/host.ts`, `src/backend/synthetic-source.ts` and `src/client/workbench.ts` (the existing `/backend` and `/client` exports stay unchanged). The Host entry starts the real managed R-101 runtime on a persistent synthetic SQLite/WAL database (`WORKNERVE_DSH_WORKBENCH_DB`, default under `DSH_HOME`) and exposes timeline query, real `ViewClient.observe()` Snapshot SSE and synthetic-source update/revoke/grant only behind `ctx.connection.admit` (`connection` + `connection.authentication` + `webServer` + `loader` injections). Only the authenticated DSH Web owner principal maps to synthetic subject A; anonymous, non-owner and client-asserted subjects are rejected with no fallback route.

Synthetic source updates do not bypass the business kernel. The panel's update button asks the Host for the next synthetic source observation; the Host alone reads either two real HTTP pages from a loopback synthetic requirements source (`WORKNERVE_DSH_SYNTHETIC_SOURCE_URL`, a test or approved synthetic provider) or uses the built-in synthetic provider derived from the current committed schedule. Product code `src/backend/synthetic-source.ts` maps those two raw pages into an `R101ReadUnit` carrying optional `occurredAt` and source `basis`; the trusted R-101 owner re-validates the complete two-page unit and commits date, occurrence instant and source basis atomically (`applyReadUnit` → `applyReschedule`; additive `reschedule_time` / STRICT `reschedule_basis` tables). The trusted command/digest are content-addressed with SHA-256 from the mapped read-unit pages (`sourceCommandIdentity`, no process-local sequence) over a deterministic canonical serialization (`canonicalReadUnitText`: recursive object keys sorted lexicographically, array order preserved, unknown fields retained for strict store rejection). Therefore they survive Host restarts, ignore external JSON object key order/whitespace, and are identical when the same source observation is retried—even when an old observation is resent after newer commits with reversed occurrence/basis key order—so the owner returns the exact persisted receipt replay (no second event, no version change, no reverted current plan, no collision with later observations); distinct observations get distinct commands. Legacy read-unit pages without occurrence metadata remain accepted; mismatched pages, malformed instants/basis, unknown fields, incomplete coverage, stale epoch and revoked/unauthorized subjects fail closed with no commit or observe notification. The timeline DTO emits the persisted per-change occurrence/basis; static Context evidence remains separate and is not passed off as the source of this change.

The client entry (`src/client/workbench.ts` + `src/client/atlas/*`, built into the formal `dist/dsh` client module) no longer uses `shell.overlay`. It registers a real keyed **`main` panel** (`worknerve`) and a native **`sidebar.panellist`** global entry labelled **“需求动态”**; clicking the native DSH sidebar row selects the WorkNerve main panel through the Host layout service, filling the central DSH region while keeping DSH's own sidebar/shell. The panel is an Atlas observation space (DSH Client `theme` service driven light/dark tokens with fallbacks, fixed resizable index, zoomable/pannable shared date axis, default-closed Inspector, search `Ctrl+K`, density, lifecycle history, host theme toggle): real R-101 lifecycle nodes, **planned-only dashed trajectory with hollow plan glyphs** when the DTO supplies no actual occurrence time (the Inspector explicitly states actual time is unknown; a solid/filled actual track is drawn only for source-provided actual dates), original/intermediate/current plan flags with measured-width packing/leader stems, change-event secondary rail anchored by real `occurredAt`/business timezone, and an on-demand 410px Inspector for requirement/node/change/evidence objects. Opening Inspector **never changes the user's index width or px/day**: it is inline only when the measured remaining canvas is at least 620px *and* the current precision can cover every real plan/reschedule boundary; otherwise it overlays, minimally pans the latest real plan window on a wide-enough remaining bed (with an explicit `Esc` hint for the full history), and closing restores only the scroll/focus. Real DSH `theme/change` switches the host sidebar/shell and Atlas together. Synthetic-source demo controls live in the **“合成数据” top-bar popover** (source updates 12-20→12-22→12-24→12-26, revoke/grant/reconnect). Real observe Snapshot invalidations refresh the timeline/Inspector in place; revoke clears restricted content and a late old response cannot redisplay it; restart/reopen keeps committed dates/basis. Single real R-101 is shown honestly without fabricated rows, people, progress or other requirements.

Real DSH Web verification (temporary `DSH_HOME`/profile, installed desktop, no daily profile changes): set `WORKNERVE_DSH_DESKTOP_ROOT` to the approved `D:\tools\dsh` installation and run `pnpm build`, then:
- `node tests/host/dsh-workbench-builtin.mjs` (`test:host:workbench-builtin`): actual trial launcher + native DSH sidebar entry + Atlas main panel with default built-in manual provider; checks layout geometry/clipping/overlap guards, Inspector (requirement/node/change/evidence), Ctrl+K search, zoom/fit/today/density/lifecycle/theme, close/reopen through native panels, no auto-poll of built-in provider, two updates then real trial restart and two more updates, 1440/dark/1920/narrow-overlay screenshots under `.nx/atlas/`, and default temp cleanup.
- `node tests/host/dsh-workbench.mjs` (`test:host:workbench`): manual external loopback provider with `POLL_MS=0`; revoke with delayed old response, regrant/retry, Host restart, 12-24/12-26 first-request commit and canonical key-order replay on the Atlas native main panel.
- `node tests/host/dsh-source-sync.mjs` (`test:host:source-sync`): automatic background poll + real observe updates in Atlas Inspector, stale/outage fencing/recovery, concurrency single-flight, restart continuation, and upgraded pre-watermark SQLite `baseline-required` in the real DSH Web main panel.
Evidence and remaining limits (DSH Web only, synthetic R-101, no Electron/real enterprise/real host identity registration/publishing/Delta) are recorded in [WN-M3-ATLAS-TIMELINE.md](../../docs/reports/WN-M3-ATLAS-TIMELINE.md); standalone browser harnesses and fixture probes are not DSH Web evidence.

### Background synthetic source sync and durable source-revision watermark

- **Configuration (operator env only; the browser cannot set URL/interval/toggle):** when `WORKNERVE_DSH_SYNTHETIC_SOURCE_URL` is configured with an independent external HTTP synthetic requirements source, the Host starts a serial background poller. `WORKNERVE_DSH_SYNTHETIC_SOURCE_POLL_MS` controls its interval: default `1500` ms; `0` explicitly disables polling and keeps manual `/control` source pulls (the deterministic manual DSH E2E sets `0`). Invalid/negative values fall back to the default. **Without an external URL the built-in synthetic provider is never polled automatically**; it remains a manual demo/trial provider driven by the panel button or control route.
- **Poller behavior:** one `setTimeout` tick at a time runs the same formal source path as manual control: read two real loopback HTTP pages → product mapping → canonical content-addressed trusted identity → `applyReadUnit` → R-101 owner atomic commit → existing store watch/observe Snapshot invalidates the DSH UI automatically (no button click or page reload). Background and manual triggers share one in-flight single-flight promise, so concurrent triggers join the same read/commit instead of overlapping or double-applying. Successful polls schedule the next interval; repeated polls of the same published observation are exact receipt replays and emit no events/notifications. Failures (`unavailable`/`invalid`/`incomplete`/`stale`/`conflict`/`stale-epoch`) make no commit and schedule a bounded exponential backoff (cap `max(pollMs × 8, 1000 ms)`) before retrying; a later successful higher revision resumes normal polling. Poller state/trace is bounded to fixed status tokens/counts/delays (no URL/body/credentials). On Host unload/close the `ctx.effect` cleanup stops/clears the timer, waits for a bounded in-flight sync (HTTP reads use a 5 s timeout), then releases observers/runtime; killed Host processes leave no timer handles.
- **Durable source-revision watermark:** sourced read-units carrying `occurrence`/provenance validate their consistent page `revision` and commit it atomically into additive STRICT table `source_watermark(requirement_id PRIMARY KEY, revision, seq REFERENCES event(seq))` in the same transaction as fact/history/receipt/basis. A different sourced observation commits only when its revision is strictly greater than the persisted high-water mark; equal/lower revision returns `{status:'stale'}`, with zero fact/event/receipt/basis/watermark changes and no observe notification (current never rolls back). Exact replay of an already committed observation uses the persisted receipt first and still returns `ok, replayed:true` even when newer revisions exist—including key-order/whitespace-reserialized retries. Invalid/malformed input, same-date no-op failure, stale epoch, unauthorized subject and conflicts do not advance the watermark. The watermark persists across SQLite/WAL reopen/Host restart. Legacy minimal read-unit pages without `occurrence` remain accepted date-only compatible (revision is not watermarked), and direct unsourced `applyReschedule` tests are unchanged. Internal built-in provider revisions advance monotonically with the built-in synthetic observation sequence (7, 8, 9, 10).
- **Upgrade policy and `baseline-required`:** `source_schema_meta(key='source_watermark', value='1')` records that the watermark-aware schema has been initialized. On first open of an older database without that marker, any existing reschedule history (`event` has rows, including an empty `source_watermark` left by an earlier candidate) cannot have its source revision reconstructed, so the seed persists `source_baseline_required(R-101, 'legacy-reschedule-history-without-source-watermark')` and never fabricates a watermark. For that requirement, exact replay of an already-committed observation still hits the persisted receipt first (`ok, replayed:true`, zero writes/notifications); every other sourced read-unit (different old revision or even a strictly higher revision) returns `{status:'baseline-required'}` and rolls back with zero fact/event/receipt/basis/time/watermark writes and no observe notification. The marker is not auto-cleared by later deliveries or retries; Host poller/manual trace records the fixed `baseline-required` status and backs off without committing. **An upgraded old synthetic SQLite database that already has reschedule history requires a fresh synthetic database path**; the new version does not delete, rewrite or silently reset the old database. A new database—or an old database with initial fact/grant only and zero events—upgrades cleanly and starts tracking the first sourced observation normally. Legacy minimal read-units without `occurrence` and direct unsourced `applyReschedule` retain their existing compatible semantics even on a baseline-required database (they do not write a sourced watermark or clear the marker).
- **Verification:** `node tests/integration/r101-source-chain.test.mjs` covers watermark advance/persistence/stale zero-side-effects/legacy compatibility/built-in monotonic revisions and the F-110-01 upgrade scenarios (pre-watermark history database persists `baseline-required` and rejects old/lower/higher non-replay sourced observations with zero side effects while exact old receipt replay and legacy remain compatible; history-free upgrade tracks normally; empty-watermark candidate upgrade also becomes baseline-required); `node tests/host/dsh-source-sync.mjs` (`test:host:source-sync`) launches the installed DSH Host with a real loopback source and `POLL_MS=120`, and—without clicking any source/reschedule UI control—observes DSH Web automatically move 12-20→12-22, then fences a stale old-revision observation (`stale`, no rollback/events), recovers to 12-24, survives an HTTP outage, recovers to 12-26, and after a real Host restart on the same SQLite continues automatically to 12-28 with ordered bases `AUTO-1..5` and no `conflict`. It also runs a manual-mode Host (`POLL_MS=0`) on the same SQLite, holds the source's second page while two admitted reschedule requests arrive concurrently, and asserts both join one single-flight two-page read/commit (2 HTTP page requests, identical token, `replayed:false`, one new history entry `AUTO-6`). Finally it starts the installed Host on a downgraded #109 history database and asserts the real poller and an admitted manual trigger both record `baseline-required` with zero writes/notifications and unchanged legacy UI/history. The existing manual E2E `node tests/host/dsh-workbench.mjs` remains passing with `POLL_MS=0`.

## 业务地图试用

在 Windows 的仓库根目录运行以下命令。试用使用已安装的 DSH Web 和单独的临时 profile，只加载合成来源。在日常配置之外创建的 `DSH_HOME` 和数据库在退出时清理。需要重启继续时，给启动脚本加 `--state .\.nx\worknerve-trial` 并复用同一目录。新试用在状态目录的 `documents` 下创建默认工作区。旧状态已登记的工作区仍保留原路径，不做迁移。需要完全隔离时请使用新目录。

```powershell
pnpm install --frozen-lockfile
pnpm build
$env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\tools\dsh"
node scripts/trial-dsh-workbench.mjs
```

在 Chrome 中打开终端显示的本机试用地址。该地址含临时访问凭据，请勿分享。首次出现预览说明时选择“继续”，然后在 DSH 左侧栏点“需求动态”。在终端输入 `q` 回车或按 Ctrl+C 结束试用。

手机竖屏若只看到左上角的宿主按钮，点开侧边栏后选“需求动态”。从今天所在的一周看起，点日期查当天记录，在需求名、节点或交付物上拖动可继续浏览。双指捏合调整视野。点时间条或阶段名进入阶段，点任务看历史，点事件读单条记录。单指上下滑动可滚动任务记录。点“定位进度”把视野外的当前节点移回来，点“返回”恢复原处。顶部“需求地图”打开索引，窄屏显示“需求”。右侧“地图工具”中可切换范围、缩放和查看全图。点“汇总”或“视野外”查看完整计数和变化方向。

初次打开时配色跟随系统，运行中切换系统明暗也会更新。点顶栏的语言图标或手机「地图工具」可在跟随系统、中文和 English 之间选择。跟随系统时采用浏览器报告的语言，中文环境显示中文，其他环境显示英文。选择只在当前标签页生效，禁用存储时刷新后恢复默认。工作台只翻译自己提供的操作、状态、提示和无障碍说明。需求、任务、交付物和证据中的原文由 Adapter 提供。语言和配色都不会重置视野、阅读位置和授权。

「回到今天」以设备本地日期为中心。点时钟定位现在，最细刻度为 5 分钟。今天线每分钟刷新，跨日时保留阅读位置。日期栏左侧显示演练的观察日或业务日，可单独定位。事件按设备时区显示，来源承诺的业务日期不变。休、班参考[2026 年](https://www.gov.cn/zhengce/zhengceku/202511/content_7047091.htm)与[2027 年](https://www.gov.cn/zhengce/zhengceku/202611/content_7085102.htm)中国大陆节假日安排。项目例外优先，同样只标班、休。点日期核对来源。其他年份只用周末底色和已有项目日历。

滚轮浏览。在总览中按住 `Ctrl` 滚动可联动缩放，`Alt` 加滚轮只改行密度。日期栏滚轮只改时间。底部或地图工具可选择加减按钮的缩放方式。在总览中反向缩放会恢复之前的比例，放大到任意位置都可以停下。

宽屏总览默认打开「阶段时间线」。首屏优先安排当前查看者正在推进或需要处理的任务。「我的工作」只列本人职责内的未完成任务，包含未排期项。切换需求范围后重新排列可见行。各阶段等高，宽度按共享时间刻度计算。并行阶段分行，短阶段的名称可放在条外。指向或用键盘聚焦日期，对照同一天各需求所处的阶段。指向时间条可核对起止时间和来源。指向交付日期变化可查看影响区间，点击查看改期依据。切到「任务与资料」查个人任务、文档和交付记录。

点需求名看全程。点时间条或任务之间的同色区域进入阶段，点阶段序号切换阶段。R-104 的「迁移测试」计划从 12/13 到 12/16，实际结束未知。R-101 的 Implementation 计划到 12/18，任务覆盖至 12/20，其中含计划。已完成阶段用实心底色，空间足够时带勾。当前和下一步分别用强调色和浅底色，后续用轮廓。斜纹表示任务覆盖。明确的起止区间画条带，只有开始时用左括号标起点，独立的计划或实际日期用细刻线标出。

#### 在同一张地图上叠加信息

「图层」初始为自动显示。鼠标停在「迁移测试」约 260 毫秒，或用 `Tab` 聚焦，直接看计划、实际和两项优先记录。试着同时选任务和交付物，点需求行的数量看全部，放大后点沿日期展开的标签。窄屏和未知日期也有行内入口。只看阶段可选「仅阶段」。全局图层选择只控制叠加信息，可通过需求筛选更改行范围。共享日历、阶段时间线和授权各自独立。

可信客户端组装入口 `createWorkbenchPlugin(React, layers)` 接受可选的 `readonly NextGenMapLayer[]`。Adapter 可以提供命名和成员引用。以下定义把演练的失败任务和设计文档放进同一层。

```ts
import type { NextGenMapLayer } from '@worknerve/contracts/nextgen';

const layers: readonly NextGenMapLayer[] = [{
  id: 'migration.review',
  label: '迁移核对',
  targets: [
    { requirementId: 'R-104', kind: 'task', id: 'T-104-4-4' },
    { requirementId: 'R-104', kind: 'document', id: 'DOC-104-DESIGN' }
  ]
}];
```

`id` 由小写字母开头，后续可用小写字母、数字、点、下划线和连字符，最长 80 个字符。首个有效声明占用该名称。目标可引用任务、文档、事件、证据和活动。共有对象保留所属需求，改期位置只在当前视图内有效。地图从当下可见的授权投影读取时间、标题、状态和跳转目标。投影更新后重新解析，忽略无效引用，撤权时卸载。定义不含脚本或权限，也不会增加快照或远程接口字段。

在需求、阶段或任务内，按住 `Ctrl` 向下滚一次沿实际来路退一层。点「返回总览」直达总览。`Esc` 沿原路返回，也能恢复打开对象前的清单。用日期栏滚轮或 `[`、`]` 调时间。双指捏拢或按 `−` 先拉远至当前对象的初始视野。再按 `−`，或捏拢至「松开返回上一级」后松手，即可退一层。

桌面左栏可以从标题进入整条需求，从阶段名进入当前工作。交付时限、未解决的风险、待排期与新变化优先显示。将鼠标移到需求行或用键盘聚焦可见交付物入口，触屏直接显示。用户主动保留的对象持续可见。

<a id="cedar-trial"></a>

### 两名成员使用同一份变更台配置

在已构建的 Windows 仓库中用两个终端分别运行下面的命令。两边都按上文设置 `WORKNERVE_DSH_DESKTOP_ROOT`。各自用新目录和独立浏览器配置文件，避免本机 DSH 登录状态互相覆盖。演练只用本机合成账号、固定规则和离线会话，不能导入其他制品、模型、凭据或网络地址。

```powershell
node scripts/trial-dsh-workbench.mjs --adapter-trial zhou --state .\.nx\cedar-zhou
node scripts/trial-dsh-workbench.mjs --adapter-trial lin --state .\.nx\cedar-lin
```

1. 在各自的终端输入 `inspect`，核对版本、摘要和范围。输入 `install`，按提示输入本次确认码。打开“需求动态”，此时还不能读取业务。输入 `authorize` 只授予本人读取 R-101 及获准附件的权限，输入 `enable` 后点“重新连接并读取”。用 `status` 查看实际状态。
2. 在地图查看交付日由 12 月 18 日改为 20 日和 22 日，核对 CEDAR-7 和 CEDAR-8。周岚能打开设计附件，林晓只能读获准材料。可在“关联会话”设为主目标，回到原生会话发送合成文字，核对同一业务版本和依据。
3. 输入 `upgrade` 并确认。原有排期和主目标保留，工作台需要重新连接。周岚可输入 `calendar-on` 另行授权只读项目日历，再在“合成数据与连接”里点“模拟调休通知”。日历窗口为新加坡时间 2026-11-01 到 2027-01-31。`calendar-off` 单独撤销日历权限。林晓无法开启该订阅。
4. 输入 `rollback` 并确认回到第一版，核对最新改期仍在，日历读取和缓存已移除。短暂 `disable` 再 `enable` 保留关联。可直接在原会话发新消息，旧轮次无法继续读取。
5. `revoke` 撤销个人授权并停用，网页不能自行恢复。重新授权不会恢复旧会话关联。需要卸载时先停用并撤权，再输入 `uninstall` 并确认。重装同一来源必须再次授权和启用，保留原业务标识、已提交事实和来源进度。另一成员不受影响。

输入 `q` 正常退出，按相同参数重启。异常中断后先核对状态并重新授权和启用。已经送达的摘要保留在该试用目录的 DSH 会话历史中。不要将这两个目录用于日常 DSH 或其他试用。命令行加 `--adapter-json` 可获得复验用的结构化结果和完整确认票据。

两个[固定数据文件](../../scripts/trial-assets)只选择内置合成能力。[受信目录](../worknerve/src/domains/integration/cedar.ts)独立固定其摘要。[维护测试](../../tests/integration/managed-adapter.test.mjs)用[离线工程入口](../worknerve/src/composition/release-engineering.ts)对固定样本构建和回放，核对规则及摘要。个人运行只读取固定材料，不执行 Builder。回放没有安装或批准权限。仅覆盖受控合成演练，真实身份、企业目录与审批、生产发布和不可信代码隔离均未验证。

安装版复跑用 `node tests/host/dsh-native-session.mjs --adapter-trial`。构建后用 `node --test tests/integration/managed-adapter.test.mjs` 验证失败切换、迟到响应、崩溃和保留策略。

<a id="schedule-review"></a>

### 核对一次把验收日当成交付日的改期

用新目录运行下面的命令。演练仅限本机 Cedar 的合成变体、当前成员、`gated` 项目的 R-101 和第 7、8 版。正常 Cedar 仍使用原有交付字段。要换成员，请换成 `lin` 并另选新目录。

```powershell
node scripts/trial-dsh-workbench.mjs --adapter-trial zhou --schedule-review --state .\.nx\cedar-review-zhou
```

1. 依次输入 `install`、本次 `confirm` 确认码、`authorize`、`enable`。在“需求动态”打开 R-101，选择“关联并设为主目标”并确认。回到同一会话询问交付日。
2. 第 7 版把验收环境调整到 12 月 20 日，审计中写明正式发布时间不变。旧解释却显示从 18 日改到 20 日。点工作台“核对改期”中的“报告交付日与验收日混淆”。也可在终端输入 `report`。同一成员可在原处或用 `status` 查看进度。
3. 第 8 版约在首次读取后 27 秒发布。即使没有人工报告，系统也会记下字段异常。重复读取只保留一次诊断。工作台标明交付待核，原会话再次询问时暂停提供日期。此时尚未核实错误，原记录仍可供比对。
4. 在启动终端输入 `verify`，对照两版来源、[合成变更说明](../worknerve/src/domains/evolution/schedule-review.ts)和回放摘要。只有认定旧解释确实错误时，才按提示输入本次 `confirm` 确认码。工作台立即隐藏待纠正的排期，旧版本查询和在途摘要失效。原始依据和已经送达的本机会话历史保留。
5. 输入 `approve` 查看这两版适用的修订。核准时单独输入新确认码。两次确认都限本次本地试用，两分钟内有效。尚未执行修正时可输入 `reject` 撤回修订，继续保持隔离。重新授权或切换版本后须重新核准未执行的修订。
6. 输入 `correct`，重新连接工作台，在原会话中再问一次。交付仍为 18 日，错误改期和对应未读已撤回，没有新增改期。再输入 `resume`。工作台和原会话只应出现一次从 18 日到 22 日的改期，依据为 `CEDAR-8`。独立的下一验证节点仍为 20 日。

输入 `q` 退出后，用原参数重启。发布器只记录已发布的合成版次，仍经获准的本机 HTTP 读取原始分页。中断后若提示核实未完成，重新授权、启用并执行 `verify`。隔离或重装不会让已核实错误重新成为当前计划。各成员分别核实，不能把本实例的复验结果用于其他安装。

[维护测试](../../tests/integration/managed-adapter.test.mjs)从第 8 版离线生成仅改变日期字段的候选，核对固定制品摘要及独立业务预期。候选拒绝第 7 版验收编辑本身不足以证明交付日不变，还需核对原始卡片、审计和第 8 版修改前值。修正与正式改期各自在提交时复核持久化结果。用 `node tests/host/dsh-native-session.mjs --schedule-review` 复跑普通终端中断恢复及同一会话的读数。测试中的确认是模拟操作者选择，不签发真实企业批准，也不替代正式独立验收。

<a id="workshop"></a>

### 在原生会话核对已知平台的交付计划

在已运行 `pnpm install --frozen-lockfile` 和 `pnpm build` 的仓库根目录启动。只使用公开合成数据。此独立 DSH Web 配置只向本机固定接收端提供一个原生工具，无外部模型、企业平台或个人接入权限。

```powershell
$env:WORKNERVE_DSH_DESKTOP_ROOT='D:\tools\dsh'
node scripts/trial-dsh-workbench.mjs --workshop --state .\.nx\change-desk-engineering
```

在本机打开终端给出的链接，点“继续”。在默认工作区的新会话里逐条发送下列文字，每次等本轮回复。

1. 发送 `核对 linden`。对照 bay 项目 R-101 第 7 版的卡片、编辑和审计。三个记录都指向 `shipOn`，还要确认这个字段是否代表正式计划。
2. 发送 `补证`。核对企业定义 LIN-7 的适用范围、流程、状态和生效动作。交付计划由 18 日改为 20 日，测试日期另列。检查新组合和候选摘要。有疑问可以发送 `依据` 重看或 `停止` 结束。
3. 确认选择后发送 `冻结 shipOn`。工具按已展示的候选摘要提交精确字节，独立验证另一版原生记录和四种必须拒绝的输入。选择不符、批准文本和含糊答复不会提交候选。
4. 验证通过后，只复制回复所列 `exports/<摘要>` 目录下的 `schedule.json` 和 `report.json`。保留原始字节。候选、工程记录、采样和会话留在本机。成员可将这两个文件单独放在本机空目录，在下节个人启动命令末尾增加 `--from-workshop <双文件目录>`。成员各用自己的状态目录并独立确认安装、授权和启用。

| 发送 | 补证后如何判断 |
| --- | --- |
| `核对 orchid`、`核对 cedar` | 已有规则分别复用 `plannedDate` 和 `shipOn`。 |
| `核对 orchid 对照`、`核对 cedar 对照` | 另一部署的首批分页缺审计。补证后对照原规则，分别改用 `shipOn` 和 `plannedDate`。 |
| `核对 linden`、`核对 linden 对照` | 公共读取与映射组件按两份不同企业定义组合，分别使用 `shipOn` 和 `plannedDate`。只有前者已有独立演练许可。 |
| `核对 缺证`、`核对 冲突` | 补证后仍缺定义，或定义与编辑不一致。保持未知并停止冻结。 |

发送 `进度` 核对当前会话。输入 `q` 退出后，用同一命令重启并打开原会话，检查点不会自动发起验证。已验证的导出缺件时发送 `重试验证`，用原候选重验补齐。导出目录含意外内容时先单独保留并移走可疑文件。候选或依据已变、留出未通过时，应重新核对、补证和冻结。旧尝试不会被覆盖。其他会话不能继承这次选择。

运行 `node tests/host/dsh-native-session.mjs --workshop` 在安装版 DSH 复跑六组核验、拒绝场景、复制交接和两名成员首次消费。运行 `node --test tests/integration/release-workshop.test.mjs` 检查替换、归属、过期提交及恢复。验证范围见 [DD-08](../../docs/architecture/software/INTEGRATION-EVOLUTION.md#change-desk-review)。

<a id="package-trial"></a>

### 把一次新组合交给两名成员

Linden 的 bay 项目采用直接发布流程。状态 30 下，只有 `published` 审计、编辑和当前卡片都指向 `shipOn` 时才更新交付日。`plannedDate` 是其他日期。该组合复用已有的变更台读取和映射组件。公共插件只构建一次，个人安装不运行 Builder 或验证工程。

**成员操作。** 在构建好的仓库根目录用两个 PowerShell 终端分别运行。每个终端都设置 `$env:WORKNERVE_DSH_DESKTOP_ROOT='D:\tools\dsh'`。用独立的浏览器配置打开各自的本机试用链接，保留访问凭据在本机。

```powershell
node scripts/trial-dsh-workbench.mjs --package-trial zhou --state .\.nx\linden-zhou
node scripts/trial-dsh-workbench.mjs --package-trial lin --state .\.nx\linden-lin
```

1. 分别输入 `inspect`，确认项目、字段和内容摘要相同。输入 `install` 后按各自的提示确认。此时“需求动态”仍不可读。输入 `authorize` 只授权本人，再用 `enable` 启用，回到工作台点“重新连接并读取”。
2. 进入 R-101。约 12 秒后，点 12 月 15 日的日期汇总，打开第一条改期依据 BAY-7。约 27 秒后再看 BAY-8。交付日从 18 日改到 21 日，再到 23 日，下一验证节点仍是 20 日。周岚可以查看设计附件，林晓没有这项权限。两边的 `status` 分别显示本人账号、实例和已接收的修订。
3. 从改期详情的“所属需求”进入 R-101，点“关联会话”并确认设为主目标。回到原生会话发送合成文字，核对 21 日到 23 日和 BAY-8。这条路径使用本机固定响应，不调用外部模型。用 `revoke` 撤销其中一人的授权，再发消息应取不到新摘要。已经送达的会话历史仍保留在对应试用目录。
4. 输入 `q` 退出，复用相同参数重启。该组合只有一个版本，不带日历、升级或回退。可按上述个人流程停用、撤权、卸载和重装。更换成员或企业范围需另用空的试用目录。

**维护者复验。** 构建后运行 `node verification/change-desk/verify.mjs`。它用[工程采样](../../examples/change-desk/sample.json)生成离线候选，再用[独立预期和留出分页](../../verification/change-desk/expected.json)核对修订、日期、来源和审计。错字段、待发布、错账号、缺页都必须被拒。采样得到 20 日，留出样本得到 24 日，成员实际读取[独立合成发布器的数据](../../examples/change-desk/source.json)。这三组日期分别验证工程、回放和运行路径。

命令只输出 JSON。成功时 `material` 和 `report` 分别是[数据制品](../../examples/change-desk/schedule.json)和[验证回执](../../examples/change-desk/report.json)的 UTF-8 内容，保留末尾 LF。失败时退出码为 1。[独立预置的演练许可](../../scripts/trial-policy/change-desk.json)随受信启动器维护，固定候选、预期、制品和回执的摘要、操作、范围、有效期及成员映射。命令不会更新许可。安装时核对精确字节和兼容性，重启复核已安装副本，许可缺失、变化或到期时停止读取。该信任边界依赖本机受信启动器及其预置配置，未验证生产发布者身份、生产审批或不可信代码隔离。

运行 `node --test tests/integration/release-handoff.test.mjs` 对照固定字节、权限、在途撤权、重启和更换合成企业的反例。运行 `node tests/host/dsh-native-session.mjs --package-trial` 复跑安装版 DSH Web 双成员流程，含仓库内新目录、普通终端确认和关联后的首次提问。范围见 [DD-08](../../docs/architecture/software/INTEGRATION-EVOLUTION.md#change-desk-review)。

### 等一次独立来源改期

构建后运行 `node scripts/trial-dsh-workbench.mjs --live-r101`，从“需求动态”打开 R-101。独立合成源从 12 月 15 日上午开始，交付日是 18 日，下一验证节点是 20 日。其余 21 条需求和日历仍然可以观察。

1. 首次读取后约 12 秒，来源发布 10:30 的联调窗口变更。点 12/15 日期汇总中的改期，展开依据，停在这条记录。
2. 约第 27 秒，发布清单又因回退演练从 20 日推迟到 22 日。原记录保留，当前交付计划更新。点“定位新计划”查看第一次改期的 20 日，返回后可核实第二条记录的 14:45 发生时间。验证节点仍是 20 日。节点提示从“与当前交付同日”变为“比当前交付早 2 天”，不受正在查看哪条历史记录影响。
3. 关闭详情，按 `Ctrl+K` 搜索 `DOC-101-DESIGN` 并打开 v1.2。约第 42 秒，文档顶部出现“新版本 v1.3”，原文和阅读位置保留。打开新版本查看快照编号和恢复校验结果的要求，正文下方有 15:20 的修订记录。
4. 约第 57 秒，新增 15:45 的实施完成记录。点它定位到“实现发布检查清单”，核对来源依据。按 `Esc` 回到新版的同一条记录，再返回可读 v1.2。联调回退演练仍受阻，交付日和验证节点均未移动。
5. 启动时可加 `--state .\.nx\r101-live`，退出后用相同参数重进会接续上次进度。重复演练选新目录。该模式使用独立数据库，不能手动推进演示。普通地图与 `--r101` 保留各自的进度。

独立进程通过本机 HTTP 提供两页完整读数。试用脚本只把自己创建的地址交给宿主。宿主从已提交的来源修订向后读，两页、依据或修订不符时保留最后确认的计划和交付物并重试。看到缺版后，即使来源暂时回答没有更新或只补回一版，也要等缺失版本全部提交才显示同步完成。浏览器可在“合成数据与连接”查看状态。撤权会停读，重新授权后从持久化位置继续。只接收 R-101 的合成改期、设计修订和实施完成记录。日历更新独立，未接企业平台。

同一授权下，宿主的 `GET /__worknerve_next/workspace?requirementId=R-101` 提供该需求的当前依据和时间判断。共享人员不会带出其他需求的活动和关系。字段与选择规则见[单需求读取](../../docs/architecture/software/BUSINESS-DOMAINS.md#4-按消费者组织上下文)。

可用 `node tests/host/dsh-nextgen-map.mjs --source` 复跑桌面和手机视口，故障注入见[独立来源回归](../../tests/integration/nextgen-schedule-source.test.mjs)。

<a id="session-changes"></a>

### 同一会话再次核对时看到了什么

从上面的 Cedar 个人试用开始。启用后在第 1 版选择 R-101 为主目标，回到原生会话，趁交付日仍是 12 月 18 日发送第一条消息。让工作台保持关闭。独立来源推进至第 3 版后，在同一会话再次发消息。

- 第二轮列出 18 → 20 日、20 → 22 日以及 CEDAR-7 和 CEDAR-8 的依据。再问时，保留当前 22 日和验证结论，说明本次核对范围无新增。
- 用相同的 `--state` 重启，重新打开原会话。一次成功接收足以建立对照。排版失败、取消或旧版本失效不会提前消费变化。目标暂缺后重现、重新关联、重新授权或升级自没有交付凭据的旧资料，都会重新建立对照。
- 在[同号任务](#task-trial)中核对改名和断连，需求交付日即使不变，也要留意当前目标和来源状态。在 [GitHub 试用](#github-local) 中，普通问题与 `核对 PR #138` 各有自己的对照。精确核对只覆盖当前事项有直接引用依据的 PR 及其头提交和合入提交的检查。未找到引用或检查证据有缺口时，无法断言没有变化。私有看板字段不会进入会话。

当前实现一次最多比较相隔 16 个工作区版本的记录。超出范围、排期记录断续或解释变更时，先列当前可核实事实，再以本次接收为新起点。摘要限制为 2,048 个 UTF-8 字节，最多列出最近四次新增改期，超出时显示省略数量。核对范围限已绑定目标、交付日和相关验证，或已绑定的 GitHub 事项与公开检查。接收回执表示本机受控接收器已接纳摘要，不能证明使用者看过内容或同意交付。

安装版复验用 `node tests/host/dsh-native-session.mjs --session-changes`。只使用隔离的合成资料和离线固定响应。

### 在原生会话中核对交付依据

在获准的 Windows DSH 0.3.0-rc.4 上，先用 `pnpm.cmd build` 构建。同一条合成改期既可从地图查看，也可关闭工作台后从原生会话读取。

```powershell
$env:WORKNERVE_DSH_DESKTOP_ROOT = 'D:\tools\dsh'
node scripts/trial-dsh-workbench.mjs --agent --live-r101 --audit orchid
```

1. 打开终端里的临时地址，点“继续”。先在 DSH 选一个会话，再进“需求动态”。左上角“会话”可随时回到对话。首次进入可用自动创建的空会话。
2. 点“Release preparation”，再点详情标题。展开“关联会话”，核对工作区、会话短号和业务对象。选“只关联”保留往返入口。也可点入阶段或任务，选择“关联并设为主目标”并确认。切换主目标只影响未来对话。
3. 点“回到会话”，在原生输入框发送任意一句合成文字。固定响应会调用只读工具，返回主目标和需求计划。首次读取约 12 秒后，查看 18 日到 20 日的改期及 ORCHID-7。约 27 秒后再次发送，核对 22 日及 ORCHID-8。用“业务关联”打开原目标，在“关联会话”查看已见轮次和实际读取版本。Agent 完成不改变业务状态。
4. 在“业务关联”可取消主目标、改选或解除。撤权阻断新交付，重授不恢复旧关联。**已经发送的摘要留在本地 DSH 会话历史中**。仅输入合成内容，退出输入 `q`，默认临时目录随之清理。若用 `--keep-state` 保留历史，按终端提示带相同参数与 `--state` 重启。此目录独立于常规试用，勿混用其他来源或日常 profile。

**读取任务上下文。** 把具体任务设为主目标后，在原会话单独发送 `读取业务上下文`。核对任务、所属阶段与需求、观察版本和可见依据。交付物仅列出标题，正文需回工作台查看。在“业务关联”里可确认本轮已读版本。下次普通提问仍会比较上次收到的普通摘要，单独读上下文不会跳过改期。

排期覆盖不完整、历史相互矛盾、待核或已隔离时，暂停交付含父需求排期的任务上下文。普通提问仍能核对目标和状态。在 [Cedar 纠偏演练](#schedule-review) 中，普通提问还能说明待核或隔离状态。纠正后在原会话重试即可。

这里用真实 Web、Agent Loop、工具、会话和 SQLite。外部来源和模型均为合成，模型端仅有进程内固定响应，没有外部服务、自然语言理解、企业凭据、写操作或主动调度。隔离演练关闭了会话预设内的子插件，避免工作目录上层的 `AGENTS.md` 在首次提问时成为额外输入。日常 DSH 配置不变。只向本启动器的合成源开放回环读取。工具结果只含一次性凭单，受控接收端复核后才读取最小摘要。覆盖范围与限制见 [DD07](../../docs/architecture/software/BINDING.md#native-trial)。

复跑安装版无头验收用 `node tests/host/dsh-native-session.mjs`，需要本机 Chrome。运行 `node --test tests/integration/nextgen-native-session.test.mjs` 可单独复核 SQLite、输入归因、断连与撤权反例。

<a id="task-trial"></a>

### 区分两个来源的 TASK-209

沿用上面的 Windows 安装版和离线接收器，先构建再用独立目录启动。

```powershell
$env:WORKNERVE_DSH_DESKTOP_ROOT = 'D:\tools\dsh'
node scripts/trial-dsh-workbench.mjs --task-trial --keep-state
```

**保持需求第 1 版，独立更新任务。** 在隔离的 DSH 选择会话，进入“需求动态”，搜索 `TASK-209`。同一 R-101 下有“星港”和“青禾”两项。打开青禾任务详情，展开“关联会话”，确认“关联并设为主目标”。回会话发送一条合成消息，核对“核对交付范围”。

1. 在地图打开“合成数据与连接”，点“断开星港”，再点“更新青禾”。星港保留最后确认的第 81 版，青禾独立升到第 14 版。回同一会话发送消息，核对“核对交付边界”。
2. 点“断开青禾”，查看任务详情和原会话摘要。两处都应说明断连、上次确认的版本与状态，当前状态待核。输入 `q` 退出，按终端提示带相同的 `--task-trial` 和 `--state` 重启，断连状态仍在。
3. 点“恢复青禾”，第 14 版重新得到确认，原关联继续可用。点“恢复星港”，再点“更新星港”。星港第 82 版未返回任务，工作区暂停显示这项任务。撤销合成授权会停止两来源的读取，重新授权不会自动接通已断开的来源。

**核对同号任务的归属。** 用新状态目录再运行一次。把星港设为主目标，青禾选“只关联”。每次点“更新已连接的任务来源”，两个来源各自发布下一条合成记录。

1. 星港任务暂缺，青禾任务改名。回会话发送消息，没有新的业务摘要，也不会把工作记到青禾。会话标题“业务关联”只列当前可用目标。
2. 星港同一任务改名后回归。打开“业务关联”，点星港回到任务，在详情核对原会话与既有轮次。缺席期间的输入不会补记。青禾同号新任务需要重新确认。
3. 星港撤回归属，青禾任务更正到另一阶段。两者均不承接原主目标或旧工作。会话最多关联 16 项，在“业务关联”确认“解除不可用关联”即可释放名额。入口始终显示，保留其他可用关联，暂缺目标恢复后也需重新关联。已交付的会话文本仍在本机保留。

业务版本变化或旧库升级后，即使可见项少于 16 项，也可能提示先确认释放名额。这个提示依据公开的会话修订和本人已确认的操作，不表示存在隐藏关联。在详情确认“解除不可用关联”可在当前版本继续添加，直到 16 项。想保留暂缺目标时，可以先解除一项可见关联再替换，或等待目标恢复。切换已有主目标不另占名额。

安装版复跑用 `node tests/host/dsh-native-session.mjs --task-refresh` 和 `node tests/host/dsh-native-session.mjs --task-trial`，后者含两份隔离状态的名额对照。检查 SQLite 升级、入队、旧确认和两个来源独立修订用 `node --test tests/integration/nextgen-native-session.test.mjs tests/integration/nextgen-task-sources.test.mjs`。

### 用另一种原生流程核对改期

在已构建且已配置临时试用环境的仓库运行 `node scripts/trial-dsh-workbench.mjs --live-r101 --audit cedar`。进入“需求动态”，点 R-101，等第一次改期到达。点 12/15 的改期并展开“查看改期依据”。保持详情打开，到第二次改期时仍能看到所选记录，同时看到当前交付改为 12/22。验证节点仍为 12/20。原生编号是 `CEDAR-7` 和 `CEDAR-8`，来源末尾是 `shipOn`。用 `--state` 重启可接续，换成 `--audit orchid` 可走另一套流程。每个组织使用独立的试用库。

| 合成变更台 | 可证明交付日的输入 | 不足以改期的输入 |
| --- | --- | --- |
| Orchid | 直接发布流程的状态 30，发布审计和 `plannedDate` 字段的前后值一致 | 仅看到编辑申请 |
| Cedar | 评审流程的状态 70，核准审计和 `shipOn` 字段的前后值一致 | 状态 30 仍待核准。`plannedDate` 是测试日期，即使变更也不能当成交付日 |

**后端装配。** 可信宿主在 `createNextGenWorkspaceRuntime` 的选项中传入 `r101Source: { operation: 'release.audit.read', tenant: 'cedar', port }`，端口由本次独立本机合成进程提供。首次仍提交 `buildR101SourceBaseline()`，之后使用 `runtime.pollR101(signal)`。该选项和原双页 `r101Stream` 互斥，两者均可搭配订阅日历。试用脚本只向安装版宿主传入自己创建的来源。浏览器不能配置来源或提供候选。

1. [受信读取端口](../worknerve/src/infrastructure/release-read.ts)只读固定的本机路径，每页复核授权。一次读取共用 5 秒和 64 KiB 解码预算，禁止重定向。[平台 Connector](../worknerve/src/domains/adapter/release-log.ts)按原生游标取得同一快照中的工单、编辑和审计，核对范围、顺序、终页及记录数。
2. [流程规则](../worknerve/src/domains/adapter/release-rules.ts)独立于平台分页。[确定性 Mapper](../worknerve/src/domains/adapter/release-mapping.ts)核对生效状态、字段、前后值、编辑引用及审计依据，只提出一条改期候选。新流程须另行核实并审查。未知流程、歧义和缺页都保留上次确认的计划。
3. [可信装配](../worknerve/src/composition/schedule-source.ts)沿用两种来源共同的排期校验、缺版恢复和事务。工作区版本、来源修订和规则版本各自独立。SQLite 的 `nextgen_schedule_origin` 以审计编号和来源修订关联工作区版本，留存受保护的流程、规则、快照和编辑引用，供后续核实。没有原生依据的旧记录不补写。查询和 SSE 继续按原授权返回改期依据。日历共用账号绑定、取消和时限，仍按整窗独立替换。

合成变更台在同一来源绑定内分别保证编辑、审计和快照编号唯一。重放比对整版规范化原生内容，包括测试日期。分页切分、对象键顺序和同一时刻的时区写法不影响重放。冲突不会推进计划或缺版水位。

**失效与恢复。** 此试用工作区只有合成主体 A。任一页返回 401 或无法核实权限的 403 时，旧观察立即关闭，历史和当前内容都停止展示。限流和临时故障期间，授权仍有效时可以查看已提交版本。后台和手动读取共同遵守来源的 `Retry-After` 期限。用 `q` 正常退出可接续。进程异常中断或撤权保存失败后，重启仍需主动点击“恢复合成授权”，再重新连接。单写者在读取前预留恢复标记，这只保护当前试用库的中断恢复，不保证识别整库回滚。

**离线验证。** 运行 `node scripts/replay-r101.mjs cedar` 或 `node scripts/replay-r101.mjs orchid` 可逐版重放合成样本。加 `--stdin` 可从标准输入读取一次合成修订的 UTF-8 JSON 页数组，格式见[独立发布器](../../scripts/trial-release-log.mjs)。结果包含规则、字段与候选证据，失败时只给出固定的原因和适用页码。退出码 0 表示映射通过，1 表示候选被拒，2 表示输入或参数无效。回放不联网、不打开工作区、不安装规则、不签发批准。当前只验证明确发生的两次 R-101 合成改期，不覆盖生产制品、通用同步或真实企业权限。

用 `node --test tests/integration/nextgen-release-log.test.mjs` 验证两个组织及异常恢复，用 `node tests/host/dsh-nextgen-map.mjs --audit` 复跑 Cedar 在安装版 DSH Web 的桌面操作、手机视口重启和撤权。

### 离线交接企业映射候选

在已构建的仓库根目录，用 PowerShell 从 Cedar 第 7 版原始分页生成候选，再开一个进程核对第 8 版。只用公开合成数据，无需启动 DSH 或 HTTP 服务。

```powershell
$draft = node scripts/trial-release-log.mjs cedar 7 | node scripts/build-r101.mjs build cedar gated | ConvertFrom-Json
$draft.mode
$pin = $draft.pin
$artifact = $draft.artifact | ConvertTo-Json -Depth 16 -Compress
$samples = node scripts/trial-release-log.mjs cedar 8
$inputText = '{"artifact":' + $artifact + ',"samples":' + $samples + '}'
$inputText | node scripts/build-r101.mjs replay cedar gated $pin
```

第 7 版会命中 `cedar.window.v1`，显示 `reuse`。第 8 版的 `checks` 应显示旧规则和候选都按 `shipOn` 从 12 月 20 日改到 22 日。交接时单独保存 `artifact` 和可信渠道记录的 `pin`，接手人使用同版受信工具和新样本。摘要覆盖规范化 JSON 内容，不能证明发布者身份或授权。不要用待核对输入自带的摘要代替原记录。

换一组获准合成样本时，命令参数依次为 `build`、组织和项目，或 `replay`、组织、项目和原摘要。账号固定为 `<组织>-reader`，对象固定为 R-101。生成时输入为修订数组，每项是[原生分页数组](../../scripts/trial-release-log.mjs)。回放时输入为 `artifact` 和 `samples` 两个字段。标准输入须为 UTF-8 严格 JSON，最多 256 KiB、1 至 32 份修订。退出码 0 表示生成或回放成功，1 表示证据需要核实，2 表示参数、输入或候选无效。

| 观察结果 | 如何核对 |
| --- | --- |
| 新组织使用 `direct/30`、`published`，编辑和审计都指向 `shipOn` | `compose` 会复用已知流程，单独生成该组织的候选。仅观察一版时仍可交接，`coverage` 为 `single` |
| Cedar 从第 8 版才改用 `plannedDate` | 单独用第 8 版生成 `revision`，查看 `changes` 和两套映射结果。再回放第 7 版，旧规则仍能解释当时的 `shipOn`，新规则会报字段冲突。应核实变更从哪一版生效 |
| 卡片、编辑与审计不一致，同一修订出现不同原生内容，或新修订的发生或采集时刻倒退 | `blocked` 给出样本序号、适用页码和核实问题。重复分页或等价时区不会增加证据份数 |

回放不会修改候选或业务记录。所有结果仍待人工核实和独立验证。适用边界见 [DD-08](../../docs/architecture/software/INTEGRATION-EVOLUTION.md#change-desk-review)。复跑 `node --test tests/integration/release-engineering.test.mjs tests/integration/nextgen-release-log.test.mjs` 可核对新组合、旧版本差异、篡改拒绝和正式游标隔离。

### 只跨日，不改计划

在新的试用目录运行 `node scripts/trial-dsh-workbench.mjs --live-r101 --rollover`。打开 R-101，等到交付改为 12/22，保持窗口开启。这个演练在两次改期后暂停交付物更新。工作区版本停在 3，验证节点和交付分别计时。

| 模拟评估日 | 12/20 验证 | 12/22 交付 |
| --- | --- | --- |
| 12/19 | 明天到期 | 还有 3 天 |
| 12/20 | 今天到期 | 后天交付 |
| 12/21 | 超期 1 天 | 明天交付 |

试用首次启动后约 45 秒进入 20 日，约 60 秒进入 21 日。原目录重进保留时间进度。按“合成数据与连接”查看评估日与来源观察时间。日期按业务时区计算，跨日重算不会写入改期、增加未读或使未采集的证据提前生效。可运行 `node tests/host/dsh-nextgen-map.mjs --rollover` 复跑。

宿主组装可向 `createNextGenWorkspaceRuntime` 传入 `evaluationClock: { kind: 'system', now: Date.now }`，在获准观察句柄上唤醒 `reassess()`。安装版独立来源模式可由可信宿主设置 `WORKNERVE_DSH_NEXTGEN_CLOCK=system`，复用已有心跳。临时试用不继承此设置。省略时钟或查询历史版本时按该次来源观察日回放。

### 先看哪些工作需要关注

默认试用从 2026 年 12 月 16 日的合成观察开始，有 22 条需求，其中 16 条进行中。例子里的需求、人员、文档正文、验证结果、日历和 Agent 活动均由本地合成来源提供。DSH Web、Adapter 校验、授权查询、SQLite 保存和 SSE 更新使用产品实现。演示不会连接企业平台。

1. 先看日期上方的汇总。进行中的需求有 3 项交付超期、2 项交付临期。点 12/17 下方的“交付 2”，可以看到 R-114 明天交付，但其实施节点已超期 3 天。翻到 12/18 可以看到 R-107 的下一节点。按 `0` 看周汇总，继续按 `[` 看月汇总，点日期再看当天的节点、交付与变化。按 `Home` 恢复个人视角。
2. 在总览或整条需求的主线旁找交付物。细线对应这一版的更新时间。靠得近的版本共用标签，`+N` 表示另外 N 条记录。点开列表再选具体版本。设计文档在独立阅读区打开，手机上占满视口。阅读时收到新版本会在顶栏提示，选中后才换版。用“返回上个对象”或 `Esc` 回到刚才的段落，用“关闭详情”回到地图。阅读中 `Home`、`End` 和翻页键只移动正文。有些资料只提供元数据，更新时间未知的资料可以从需求的交付物清单里查找。
3. 点“演示变化”播放余下三次来源更新，可随时暂停。手机点“演示”打开合成数据面板。也可以按下面的发布演练逐次推进。第一批变化影响 2 条需求，共 5 条未读。R-103 从 12/14 推迟到 12/30，改期发生在 12/16 16:15。点视野外的方向与数量，可以先定位再阅读。查看改期后，超期的实施节点仍需处理。R-101 的设计文档从 v1.2 修订到 v1.3，原文和新版可相互跳转。
4. 在 12/15 的日期汇总点开 R-101 10:30 的改期。详情先显示所选的 12/18 → 12/20，此后又改期 3 次，当前交付计划是 12/26。点“定位发生时间”回到当日 10:30，点“定位新计划”查看 12/20 的当时计划。两处标记都能点回这次改期，点“查看改期依据”核对版本和来源。排期不完整时只列已知记录。长清单可按需求编号、记录内容或日期筛选，例如在“动态”里输入 `R-101 设计文档 v1.2`。日期汇总中的长清单还可以单独看交付、节点或动态。
5. 只有查看具体记录才会写入个人已读状态。时间定位、展开聚合、滚动和经过提示都不会把整组记录标为已读。同一授权的页面共享已读状态，刷新、重复恢复有效授权或沿用数据库重启不会重播旧变化。任务进度只有在来源明确报告当时已完成时才会作为完成事件。撤权后停止观察并清除该授权的未读状态。系统减少动态效果或在“合成数据”关闭提醒动效时，仍显示风险、未读和计数。

临期包括观察日、明天和后天三个自然日，超期单算。日期按合成来源的业务时区计算，观察日随来源快照推进。周末有底色，合成日历指定的 12/19 补班、12/25 年末假期、1/1 新年分别标明班或休。这些例外只说明项目日历，不能当作法定假期或自动延期的依据。资料不全时不推算未经核实的截止日。

### 添加只读日历订阅

后端入口为 [`subscribeICalendar`](src/backend/icalendar.ts)。受信任的宿主或企业 Adapter 提供订阅地址、获准的读取端口和工作区绑定。一个工作区可挂一份日历。试用由[本地合成来源](src/backend/nextgen-calendar.ts)提供标准 ICS 文件，浏览器不会请求订阅地址。

```ts
import { subscribeICalendar, withCalendarSubscription } from '@worknerve/dsh-plugin/backend';

const feed = await subscribeICalendar({
  ...approvedBinding, // subject、unit、accountBinding、businessTimeZone、from、through
  label: '项目工作日历',
  url: approvedCalendarUrl,
  read: (url, { signal }) => approvedReader.readCompleteText(url, signal),
  watch: (refresh, withdraw) => approvedReader.watch(refresh, withdraw),
  dayKinds: { HOLIDAY: 'holiday', WORKDAY: 'workday' }
});
export const { name, inject, apply } = withCalendarSubscription(feed.subscription);
```

受信任的 DSH 插件入口可以直接导出上面的三个值。当前 NextGen 试用只映射合成工作区 `A`，保留原登录与授权检查。插件负责启动和退出，不要再为同一份订阅创建第二个工作区。接入后由该来源更新，演示调休按钮和控制指令均不可用。安装版的[隔离接入示例](../../tests/host/fixtures/dsh-calendar-entry.mjs)使用本地合成文件，可用 `node tests/host/dsh-nextgen-map.mjs --subscription` 复验。

独立使用运行时时，可以改为调用同一后端导出的 `createNextGenWorkspaceRuntime({ databasePath, calendar: feed.subscription })`，用 `await workspace.calendarReady()` 等待首次读取，退出时执行 `workspace.close()`。

示例中的绑定和读取器由调用方提供。使用 `https://` 或 `webcal://`，后者转成 HTTPS 交给读取器。由读取器限定获准的地址、重定向、凭据、时间及响应字节数。只返回完整文件，获取失败或缺页应抛错。地址可能带有私密参数，请勿写入标签、单元身份或错误信息。浏览器控制接口不接收任意 URL。

- 启动先监听再读取。短时间内的通知合并读取，文件损坏时显示不可用，等待新通知或主动刷新。注册或读取暂时失败时，当前订阅最多自动重试三次。持续通知不会重置失败次数。重试用完后若仍有新通知，等通知平息再核对一次。若这次也断连，就暂停自动读取。调用 `await feed.refresh()` 可主动恢复。没有推送时可以省略 `watch`，在获准的同步时机主动刷新。
- 调用 `feed.unsubscribe()` 或由来源发出撤销通知会立即中止读取，重用同一个订阅对象不会恢复。需要重新核实来源并建立新的订阅。个人撤权也会中止读取，重新授权后按新的授权范围重新获取。
- 默认以规范化日历内容判断变化。来源有整份单调修订号时可设置 `versioning: 'source'`，由 `read` 返回 `{ text, observedAt, revision }`。单个事件的 SEQUENCE 不代表整份日历。旧数据、部分结果和同版冲突不推进检查点。
- 支持 [iCalendar 2.0 VEVENT](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.6.1) 全天及跨天日期、UTC 时刻、业务时区的本地时间。结束日期不计入区间。普通活动列在“订阅日程”。只有明确映射的全天分类能标记放假和补班。私密及取消的活动不显示。日历不改变需求期限、历史或未读。
- 提供一份带 `VERSION:2.0` 和非空 `PRODID` 的完整日历，使用公历。每项的 `CLASS`、`STATUS` 和起止时间放在对应的 `VEVENT` 内。事件字段散落在日历外层会拒收整次读取。外层只接收 [RFC 5545 的日历头](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.4)、[RFC 7986 的日历元数据](https://www.rfc-editor.org/rfc/rfc7986.html#section-4)和 `X-` 扩展，包括日历名称、UID 和分类。若确实已清空，读取器可以返回仅有完整日历头和结束标记的空文件，读取中断时请抛错。
- 由读取器将重复规则及例外展开成有独立 UID 的单次事件，时长转为明确结束时间，其他时区转为 UTC。未展开的重复规则、无法确认的时区、冲突日期或不完整文件会使本次日历不可用，保留上次成功检查点。当前限单次 100 万字符、最长 1,098 天窗口、4,096 项日程日期记录。

试用时在“合成数据与连接”选择“模拟调休通知”，点 12/17 查看两项交付、发布决策和 10:00 的协调会。补班从 12/19 移至 12/20。用 `node tests/host/dsh-nextgen-map.mjs --calendar` 复跑双窗口演练，接口回归见 [订阅用例](../../tests/integration/nextgen-icalendar.test.mjs)。

### 从今天的工作判断能否发布

1. 在新试用目录打开“我的工作”。合成演示账号周岚有 7 项当前工作和 2 项接下来的工作。先看受阻、超期和今天需处理的事。点“全量回归”可定位到“客户数据迁移演练”。按 `Esc` 或点“返回上个位置”回到原清单和任务，再按 `Esc` 收起。按 `Home` 回到个人视野，按 `0` 在共享日历上比较 16 条需求。窄屏直接在日期线上方看需求、个人责任和风险，从左上角打开完整索引。
2. 点“客户数据迁移演练”的需求名称看整个生命周期，点“迁移测试”直接看当前的 4 个测试项。同日的“发布决策”和“运行与复盘”共用 12/17 的日期位置。点数字展开两个阶段，选择“发布决策”或“运行与复盘”。在缩远的总览里，把指针移到该需求轨迹上，找到“迁移开发”，点名称或对应时间条进入。不同任务按共同日期对齐。看“数据 · 回执映射”由谁负责、交给哪项测试，打开设计文档 v1.3 核对“支付流水号 + 回执编号”。`Esc` 关闭详情。
3. 在“迁移开发”横向滑到有效时间边缘后继续长滑，松开切到相邻阶段。也可按住 `Shift` 滚动，或按 `Shift + →` 进入“迁移测试”。轻滚只预览，松手后退回。一次连续手势至多跨一个阶段。点“数据一致性检查”看每轮经过，也可以直接点时间轨迹上的第三轮失败。对照三次运行从缺 128 条回执到 12 条、3 条的变化。12/16 12:10 的 Agent 分析只是待核实的假设。
4. 保持第三轮选中，在“合成数据”里依次点三次“模拟来源更新”。第一次同时将 R-103 交付日调整到 12/30，并带来 R-101 的设计修订、实现任务完成和校验证据。第二次带来回执映射自查、评审、交付和 16:47 的修复记录，测试仍未通过。第三次带来 17:12 的复测与报告。只有 `staging · migration-2026.12.16` 的最新一轮通过，12/14、12/15 两个版本仍各自未通过，汇总显示“结果不一致”。点“迁移测试”旁的这一提示，核对许澄负责的三个版本，选任一版本定位到它最近的一轮。按 `Esc` 回到所选版本，再从“依赖此任务”查看发布决策和前置任务。如果历史记录缺环境或版本，无法确认同范围的冲突轮次会保留为“结果待核”，不会增加通过项。
5. 从第三轮沿关联进入修复，再到“数据 · 回执映射”的交付记录，检查变更正文和证据。按 `Esc` 沿访问路径返回，核对仍在同一轮、同一阅读位置。点任务旁的阶段名回到该阶段。用日期标尺或 `[`、`]` 改变时间精度。窄屏阅读时任务身份留在顶部，向下滚动能读到复测报告并打开证据。
6. 到“发布决策”查看发布前验证。仍只有 1 / 4 项通过。这里统计明确依赖的测试，点击阶段名可回到对应测试。平行阶段只在被引用时计入，缺少依赖或范围不完整会提示待核。点“异常回退演练”查看缺少全量快照如何阻塞回滚与值班确认，打开共享检查单核对回滚步骤。检查单和复测均不能替代发布批准。

已授权的 `GET /__worknerve_next/workspace?requirementId=R-104` 返回相同的 `verification`。其中 `checks` 区分每轮结果、不同环境和版本的结论以及任务状态，`releases` 列出实际依赖的测试、其他任务和待核引用。重读历史版本会以当时的来源重新计算。旧宿主没有提供此字段时，仍可查看各轮记录，已完成测试的结论保留为待核。
7. 在“合成数据”撤销授权，确认索引、详情、共同观察和个人清单全部消失。恢复授权后显式重连，按最新快照重新读取。

### 两条流水线都报告了第 51 次尝试

在已安装 DSH 的 Windows 本机，从仓库根目录启动独立合成试用。复用同一目录可接续，重新演练请用新目录。

```powershell
$env:WORKNERVE_DSH_DESKTOP_ROOT = 'D:\tools\dsh'
pnpm.cmd build
node scripts/trial-dsh-workbench.mjs --verification-trial --state .\.nx\test-targets
```

1. 从“需求动态”进入 R-101，点需求名 Release preparation，打开 Release decision。发布前置验证显示 0 / 1 项通过。打开“上线前验证”，可以看到 pipeline-a 的 rollback 在 staging 测试 K1，尝试 51 未通过。执行已经结束。
2. 点“关联会话”，确认设为主目标。点“回到会话”，发送一条合成消息，核对尚未恢复的目标。原生工具只向本机固定接收端交付当前获准摘要。已发送的内容保留在该试用目录内。
3. 从“业务关联”返回同一任务。每点一次“模拟来源更新”，可回原会话发一条消息核对同一业务版本。第一次收到 pipeline-b 的 rollback 和 pipeline-a 的 signature，编号也都是 51，两项通过仍未解除原失败。第二次 pipeline-a 断连，当前结果待核。第三次收到 pipeline-a 的 rollback 尝试 52，复测通过。该验证项计入通过数，需求仍在进行中。
4. 在“测试记录”打开原失败查看来源和尝试编号。输入 `q` 后按原命令重启可重读历史。用 `node tests/host/dsh-native-session.mjs --verification-trial` 复跑，包含重启和撤权。

两份[本机原始记录](src/backend/verification-trial.ts)按固定作业映射生成完整合成观察，沿正式 Adapter、SQLite、授权读取和 SSE 到达工作台。断连在本机合成，未接企业流水线。此入口不使用排期 Adapter，不向浏览器开放输入来源或填写验证结论的接口。

### 只查当前任务和指定报告

在获准的 DSH Web 会话里，第四轮复测到达后，先读 `GET /__worknerve_next/workspace?taskId=T-104-4-4`。看 `check.scopes` 中的三个版本和四次运行，`prerequisites` 与 `linkedTasks` 指向回执映射和发布决策。按 `edges` 对照复测事件、报告和证据。返回的 `documents` 只含版本和引用。通过同一授权会话按需取得一份正文。

```js
const endpoint = '/__worknerve_next/workspace';
const taskId = 'T-104-4-4';
const result = await fetch(endpoint + '?' + new URLSearchParams({ taskId }));
if (!result.ok) throw Error('无法读取当前任务');
const task = await result.json();
const report = task.documents.find(d => d.id === 'DOC-104-RETEST');
if (report) {
  const params = new URLSearchParams({ taskId, documentId: report.id, digest: task.digest });
  const response = await fetch(endpoint + '?' + params);
  if (response.status === 409) throw Error('业务观察已更新，请重新核对任务');
  if (!response.ok) throw Error('当前无法取得报告');
  const { document } = await response.json();
  // document.text 为可选的非可信纯文本。
}
```

核对 `activityReferences` 中的 `ACT-104-2`，可见 12:10 的分析只引用三次失败和当时的设计版。后来修复、第四轮通过仍列在任务记录中。R-101 的 16:20:05 校验回执属于 `evidenceIds`，与五秒前活动的输入分开。对照工作台可运行 `node tests/host/dsh-nextgen-map.mjs --activity`。

此读取不改个人已读。任务或文档不在所选范围内返回 404，撤权后拒绝，两次查询之间业务摘要变化返回 409。任务摘要和文档分别限 32 KiB 和 128 KiB，超限返回 413。不能混入历史版本、其他选择器、重复字段或用来订阅实时流。实跑见 [DSH 宿主验证](../../tests/host/dsh-nextgen-host.mjs)。

### 找依据与对照

从“需求动态”筛选 `EVD-104-RETEST`，打开证据后点“定位这轮测试”。核对第 4 轮的构建、结果和 17:12:00 的来源时间，证据本身晚 5 秒形成。按 `Esc` 回证据，点观察时间可单独定位 17:12:05。再按 `Esc` 回证据，继续返回可恢复原筛选。Agent 活动时间、设计文档的更新时间也可定位。复测报告也可直接定位。仅有任务归属或相同时间的交付物保留原信息，不自动匹配轮次。

- 用 `Ctrl + K` 搜索“联合业务键”或“异常回滚步骤”。结果显示可读正文的命中片段，打开全文后可逐处定位。顶栏还可按人或系统追踪。
- 在事件旁或对象详情点“加入观察”，也可在搜索结果按 `Ctrl + Enter` 加入并继续查找。对照带沿用同一时间比例。点对象查原文，用 × 或“清空”结束。此操作只影响观察视野。
- 主机从经鉴权的 `/__worknerve_next/viewer` 提供合成身份。个人工作只计来源明确分配给查看者的开放责任。即使“补齐区域验收清单”还未排期，也能在个人面板找到负责人和下一件要办的事。完成项实时退出清单。主机未绑定查看者时按普通授权视图展示。
- 在动态中筛选 `ACT-104-2`，核对 12:10 的失败分析和它引用的设计、三轮失败。推进合成更新后，同一任务的修复和第四轮通过单独列出。点一轮可回到原始记录。分析仍待人工确认，测试项仍有两个版本未通过。筛选 `ACT-101-1` 可以读到当时引用的 v1.2，后来的修订保留自己的版本。
- R-101 的“实现发布检查清单”有一条待确认建议（ACT-101-2）。可暂时忽略或恢复提醒。任务完成后这条建议仍能在历史中查到。提醒偏好只影响本次观察，不会确认建议、增加工作项或变更业务事实。

**本轮聚焦单条需求（2026-12-18）。** 按维护者确认，本轮先沿同一需求的开发分支、测试项、执行轮次追到对应开发任务与设计依据，再返回原观察位置；跨需求依赖展示、影响推演与全局自由画布暂缓，保留已有对象身份、关系类型、授权查询与临时共同观察结果。总览在缩小时采用按同一日期比较进度的简化布局；深入后只展开当前焦点附近有来源依据的内容，不再把需求内部工作压成通用任务卡列表或独立表格页。

**标记依据。** 每个在进行的需求从当前任务、直接依赖和有来源的证据中找可操作项。开发阶段优先采用当前任务关联的设计文档，或已完成的前置设计任务的交付物。设计阶段可读需求说明，验证和发布阶段可读验证记录。文件需要可读正文和不晚于观察时刻的更新时间。缺少依据就不推荐材料。相同优先级下，已完成且引用同一任务和当前材料的 Agent 活动、任务与文档内容的匹配程度参与排序。无法区分时并列展示。Agent 活动不能证明业务已完成。

合成来源不会把尚未发生的改期、实际完成、文档更新、证据观察、Agent 活动或事件写成已观察事实：这些时间都不晚于快照的观察时刻；晚于观察时刻的只能是计划日期。验证测试项的列表、Inspector 与对照带统一显示观察到的测试结论（通过、未通过、结果不一致、结果待核），同时保留来源执行状态，不用“已完成”掩盖未通过的测试。判断先后时区分来源事件、计划期限与资料更新时间。对照缺少日期的对象时明示未知。任务正在依赖的依据可以在任务旁直接打开，资料的修改时间不能代替任务执行时间。

选择“保留在地图”可以在当前页面临时覆盖一条路线的推荐，“恢复自动”重新跟随来源。关闭地图或撤权后清空。默认不需任何标记操作。试用只消费本地获准的合成记录，模型插件关闭，不发送正文、不发起推理或创建 Agent 会话。文档正文是可选纯文本，旧版本仅有元数据时按原样显示。

**核对待开始的工作。** 在“我的工作”打开“身份绑定审计追踪”。周岚的实施任务待开始，已超期 6 天，前置方案设计仍由孙禾、林晓推进。点下方“依赖 · 方案设计”核对负责人和交付物，连续返回到实施任务、原清单。只在当前工作上提示还需核对的直接前置，不把同事的状态写到本人名下。独立来源演练里，R-101 验证任务依赖设计和实施，设计文档更新时实施仍在进行，收到实施完成记录后这一项才完成。可从单需求读取的 `verification.prerequisites` 核对，验证本身仍待开始。

**查与我相关的动态。** 首次模拟更新后，周岚的“现在”从 7 项变为 6 项。“我的工作”出现 4 条相关未读，包含实现发布检查清单的完成记录、证据、Agent 活动和前置设计交付物。R-103 交付改期仍在“所有动态”中。个人动态包括本人任务记录、同一需求内明确前置任务的事件与交付物，以及仍有本人未完成任务的需求改期。来源直接指向任务节点的证据可归到本人，只有阶段归属的证据留在所有动态。仅在同一需求中不代表自己负责。共享文档使用同一条已读记录。

在“与我相关”中筛选 `R-101`。定位设计文档可核对更新时刻，未读数不变。打开 v1.3 后可翻到 v1.2，逐层返回到筛选结果。“关闭详情”可直接回到地图。本次浏览中的清单筛选、页码和原行焦点只在当前视图使用，刷新或撤权后清除。

**继续上次观察。** 同一标签页内刷新或暂时离开 DSH 再回来，会恢复上次的筛选、时间范围与精度、相机位置、生命周期及阶段和任务内的阅读位置、当前选中对象、打开的对象详情、临时共同观察和“保留在地图”的选择，返回按钮仍能沿之前的观察历史回溯；`Home` 或“回到地图”仍回到默认视野，但只调整视角，不会清空临时共同观察（要结束请点“清空”或各行的 ×）。整页刷新后 DSH 可能先显示宿主自带落地页，需再点一次左侧“需求动态”；插件重新挂载后的首帧直接恢复现场，不会先显示默认再跳动。记忆只保存在当前标签页的会话存储中，内容只有坐标、编号和观察选择，不含搜索词、业务正文或标题；它绑定当前授权工作区与查看者，工作区或身份不同不会复用。撤权、未授权或切到旧版入口会立即清除；重新授权后按最新快照重新计算。关闭标签页或新开标签页不会恢复旧位置。

**来源更新暂时未到。** 命令回执与授权快照可能先后到达。等待期间连接按钮显示更新状态，暂停自动演练与再次推进，保留撤权。若 8 秒内没有等到相应版本，工作台关闭旧视图，重新核对权限并读取一次。没有版本变化的安静时段由安装版宿主每 4 秒发送不含业务内容的保活消息，连续 14 秒未收到保活也会重新核对。保活本身不改变业务版本、授权、未读或提醒。恢复失败后可手动重连，恢复过程不会重发更新命令。原授权范围未变时，镜头同时恢复行位置，只记录数字顺序。点撤权立即清屏并停止旧订阅，单独等候宿主确认。未确认时可重试撤权。浏览器冻结或系统休眠期间计时可能延后。

### 复验与回退

- 运行 `node tests/host/dsh-nextgen-map.mjs --shared` 可复验共享交付物。在隔离库中从 R-104 打开联审记录，定位到时间线再打开，返回原任务，最后撤权并重新连接。
- 复验 Agent 分析、具体执行、阅读返回和撤权时，用 `node tests/host/dsh-nextgen-map.mjs --activity`。
- 只复验竖屏、阅读位置和左栏时，运行 `node tests/host/dsh-nextgen-map.mjs --reading`。从 DSH 窄屏入口开始，用 Chrome 触控模拟在节点和交付物上拖动、查看多版本文档、接收实时更新并切换回桌面。可组合多个专项参数。
- `node tests/host/dsh-nextgen-map.mjs` 在真实 DSH Web 与 Chrome 中检验地图手势、观察恢复、个人工作、撤权、重启和上述迁移演练。加 `--viewport` 检查本地时钟、分轴缩放、同日选择、手势取消和精确返回。加 `--journey` 可单独复跑迁移。加 `--signals` 可单独复跑日历汇总、时效提醒、交付物、离屏定位、已读与实时演示。加 `--history` 可单独复跑手机竖屏阅读改期依据时的历史重排和返回。加 `--personal` 可单独复跑个人变化、动态筛选返回、共享未读与撤权。已安装 Playwright FFmpeg 时设 `WORKNERVE_MAP_RECORD=1` 录制过程。截图、记录和录屏位于 `.nx/map/`。
- `node tests/host/dsh-nextgen-host.mjs` 检查主机授权、四个来源版本、关系查询、变化流和重启。运行 `node --test "tests/integration/nextgen-*.test.mjs"` 检查合成来源、时间、关联和授权投影。
- 默认数据库为试用目录内的 `worknerve-nextgen-workspace.sqlite`。旧试用目录沿用其历史内容。要查看新样本，在新的临时目录启动即可。
- `node scripts/trial-dsh-workbench.mjs --r101` 保留原有 R-101 工作台。点击计划和轨迹查看依据，从“合成数据”依次模拟改期到 12/20、12/22、12/24、12/26。该路径使用独立的 `worknerve-trial-r101.sqlite`，由 `node tests/host/dsh-workbench-builtin.mjs` 复验。
- 日期、阶段和交付物共用时间投影。DSH 提供 React，文字和按钮用原生 DOM，连接线和底图用 SVG 与 Canvas 2D。大列表按镜头可见区挂载对齐索引，保留搜索和完整索引。浏览器的 IntersectionObserver 只控制可见提示的绘制，业务时效和个人已读由授权视图给出。
- 对照 [Atlas 原体验与地图原则](../../docs/PRODUCT-ROADMAP.md#nextgen-product-principles)。本试用保留原 P2 验收义务，模拟数据、触控模拟和浏览器录屏均不覆盖企业接入、物理触控板、完整读屏及长期运行验收。
