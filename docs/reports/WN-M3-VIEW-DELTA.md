# WorkNerve #65 · M3 授权增量帧与断流后的快照恢复 · 实施与自测报告

## 任务、授权、基准与候选状态

- 任务：`WN-M3-VIEW-DELTA` / [#65](https://github.com/LordVenatagon/dsh-worknerve/issues/65)，父目标 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。Intake：[issue #65 comment 7723693815](https://github.com/LordVenatagon/dsh-worknerve/issues/65#issuecomment-7723693815)。执行身份：协调者 `lead` 委派的独立实施会话 `view-delta-implementer`，attempt `m3-view-delta-01`，单一实施写入线；首版实施/自测/变异/报告于 Asia/Singapore 2026-12-15 12:38–13:00 前后完成；第一轮独立复核后的整改、重建、实跑、变异与报告更新于同日 13:09–13:20 前后完成；第二轮独立复核后的整改、重建、实跑、变异与报告更新于同日 13:31–13:40 前后完成（窗口 02:00–20:00 内）。
- 授权：[常设阶段接续 WN-STAGE-CONTINUE-20261215-r1](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7719924098) 与连续交付规则 PR #87；仅公开合成数据、实际 ViewClient/客户端代码与本地 SQLite。真实企业数据/凭据、#10 封存域/PR #21、真实宿主外发、发布部署、完整生产 SDK、阶段/产品验收不在范围。
- 起始基准：`main` = `c11dbcad01987b039828a394e80dfc3292c0a969`（clean；#60 PR #90 已合流，#61/#62/#64 已交付）。任务分支 `codex/m3-view-delta`，工作区 `D:\itemPerson\dsh-worknerve`。
- 提交记录（分步提交）：
  - `ae712c206face6b317e370390a16ded7ff0689b7`：首版生产实现、公共契约、合成 fixture/端到端测试、契约说明。
  - `b023e09f811e1b54a59283fdcdcc11f282f44ff2`：首版增加单需求 `requirementId` 授权投影测试（生产源未变）。
  - `7c25c63fcb6a362c4488a39e466aa1eb18b07d1a`、`0f3b66efa5bf6613cfaf262aa7bdc33b45ce2d2f`：首版报告及草稿 PR 链接；其候选 head `0f3b66e` 被独立复核判 NEEDS_REVISION（见下节，保留记录）。
  - `e3fea17574907a6e562fc1ff6a8001f3984ff9ae`：第一轮复核整改 F1–F4（生产实现、fixture、回归测试、契约说明）；F5 报告随本报告提交。
  - `b5f0cbda15da87b6a02f5daf3e255263e8b6f9ef`：第一轮整改报告（F5）；该 head 被第二轮独立复核确认 F1–F4 原始反例关闭，并新增 F6/F7。
  - `08e81d8e1c3df61301bdd77e4e43898d19f3d466`：第二轮复核整改 F6/F7（生产实现、回归测试、契约说明）；报告随后更新。
  - 本报告所在提交为分支最终候选 head；精确 SHA 以 `git rev-parse HEAD`、远端分支与草稿 PR 为准。
- 草稿 PR：[LordVenatagon/dsh-worknerve#91](https://github.com/LordVenatagon/dsh-worknerve/pull/91)（Draft；未合流、未标 ready）。
- 状态：**review-ready（第一/第二轮独立复核整改完成，仅实施方自测/变异/文档；等待第三轮独立复验）**。未合流、未标 ready、未签发独立 PASS 或阶段验收；本报告不预签 PASS。

## 第一轮独立复核记录与整改（F1–F5，保留历史）

- **首轮独立复核（非实施者）**：绑定 base `c11dbca` / head `0f3b66efa5bf6613cfaf262aa7bdc33b45ce2d2f`，结论 **NEEDS_REVISION**。正向确认：真实 #60 store→真实 ViewClient→client store 连续两变化逐帧、隐藏静默、幂等、错流/epoch/缺帧/溢出/reset/迟到、撤权当前 observer 清屏、降级、旧回归/类型/构建通过。阻断项如下：
  - **F1 blocker（旧 ViewClient 通过未创建兄弟 hub 复活）**：首版只在当前已存在的 hub 上 fence；惰性创建 hub 前不检查永久 fence。探针 P1a：store.revoke 后旧 delta observer 已 closed revoked、query unavailable，但同一旧 view 的 `observe(read)` 惰性创建 Snapshot hub 并交付旧 R-101@12-18 active；P1c：仅 Snapshot observer 先检出策略撤权 closed revoked 后，旧 view.observeDelta 仍新建 hub 交付空需求 active，重授权+poll 后旧 observer 复活 R-101；P1d：撤权已检出后立即重授，旧 view.observeDelta 直接得新基线。首版报告“旧 ViewClient/句柄拒绝复活”不准确。
  - **F2 high（#60 grant 已撤时新 ViewClient observeDelta 自动 fallback 旧画面）**：首版 managed `deltaSource.open` 将 openHandle 非 ok（撤权/无 grant）折叠为可回退 `unavailable`，observeDelta 无条件回退 #64 Snapshot，而 Snapshot authority 不查 Delta grant。P5：revoke 后新 `openView('A').observeDelta` 得到 fallback invalidation R-101@12-18、active、store ready；同状态新 `observe(read)` 也交付旧 Snapshot；grant+poll 后 fallback 仍 active。首版报告“revoked 不会伪装回退成功”不准确。
  - **F3 medium（instant→plannedDate 字面前缀不稳定/猜日期）**：首版对 `kind:'instant'` 取字面日期前缀，等价时刻不同 offset/Z/大小写 t/空格可能得到不同日期（`2026-12-19T00:30+08`→12-19 vs `2026-12-18T16:30Z`→12-18），且仅认大写 T 会拒绝合法小写 t/空格。要求 v1 最保守只接受 `kind:'date'`。
  - **F4 medium（帧路径不重验 contextRevision）**：首版 authority.revision 只在 resnapshot 使用；基线后 `access.bumpRevision()` 不改 mayRead 时 Change1 仍以 delta 交付 active；revision 抛错/undefined 时帧仍交付直到下一 poll。要求帧解码/授权前与最终提交前读取并对比已确认基线 revision；缺失/抛错/变化不得发布 delta。
  - **F5 low（报告）**：需更新上述反例/整改/回归/残余，准确区分“当前 observer 关闭 / 旧 ViewClient 全部 API 永久 fence / 新 ViewClient fallback 主体许可”；建议补“reset 通知丢失仅靠 poll”测试并说明结果；可加固客户端 store 拒绝 closed 后迟到/错 incarnation/重复 sequence 事件。
- **整改结果（均已实跑）**：
  - **F1 已整改**：`createViewClient` 建立客户端级永久 `fenceReason`（`revoked`/`generation-closed`/`disconnected`）；`applyFence` 首次 latch 后同时关闭当时存在的 Snapshot/Delta hub 并清理授权 watch；`observe`、`observeDelta`、`observeSnapshotFallback`、`query` 在任何惰性 hub 创建/读取前检查永久 fence；任一 hub 永久 fence 后旧 ViewClient 两侧 API 全部永久拒（新 hub 不再创建/读取、旧画面不复活）；仅新 ViewClient 可得新基线。新增回归：`F1 P1a/P1d...`、`F1 P1c...`（覆盖未创建兄弟 hub、仅 Snapshot 检出撤权、两 hub 同时存在、重授后旧 ViewClient 仍拒）。
  - **F2 已整改**：`delta-store.ts` 新增只读 `authorizationState(subject)` 区分 stream 存在但 grant 缺失/停用（`inactive`）与真正 no-stream/unavailable；managed `ViewDeltaSource` 保留 `authorizeSubject`（inactive→revoked）且 `open` 对 inactive 返回 `unauthorized`（不再可回退）；`assemble` 将受信 `authorize` guard 注入 Snapshot/context authority 与 ViewClient query；managed Delta store 启用时给已观察 ViewClient 注册受信授权 watch，在 revoke/grant generation 替换通知上立即 fence 对应旧 ViewClient（含仅 Snapshot observer 的旧 view）。撤权/无 grant 后新旧 ViewClient 的 `observeDelta`、`observe(read)`、`query` 均 closed revoked/不可用且无旧画面；只有真正 no-stream/未初始化/不支持/首次真实故障才允许 fallback。新增回归：`F2 P5...`（revoked + 存在 fallback source；新建 observeDelta/store/observe(read)/query；仅 Snapshot 旧 view 立即关闭；grant 后旧 ViewClient 仍 fence、新 ViewClient fresh baseline；另覆盖 stream 已初始化但无 grant）。
  - **F3 已整改**：v1 `plannedDateFrom` 只接受 `next.kind === 'date'`；任何 `instant`/interval/uncertain fail closed（unavailable），不取字面前缀、不猜时区/日历日期。新增 fixture `instantPlanValues`/`instantBaseline*`/`instantChange*`；回归 `F3:...` 用真实 #60 store 接受同 instant 的 +08:00、Z、小写 t/z、空格、-05:00 五种合法 canonical 形式，逐一确认 delta view 均闭合 unavailable、无事件/store 快照本身有效，并覆盖 date→instant 中途变化 `invalidate:projection-unavailable` 无 delta/无旧日期重用。
  - **F4 已整改**：record 保存 `confirmedRevision`（resnapshot 成功时由 revisionBefore/project后 revisionAfter/verifyRead 后 revisionFinal 复核并确认）；`processFrame` 在解码/授权前读取 `authority.revision()`：缺失/抛错→fail closed unavailable，与 `confirmedRevision` 不同→不解读/不应用，发 `invalidate reason:'refresh'` 并受权重取 fresh Snapshot 确认新 revision；在最终 lease 读取后、原子提交前再次读取 revision：缺失/抛错→关闭 unavailable，前后变化→不提交该帧，发 invalidate refresh + resnapshot 重确认。resnapshot 重取也在 verifyRead 后再次校验 revision。新增回归：`F4:...` 覆盖基线后仅 bumpRevision 不改 mayRead 的 P2（Change1 不交付 delta，改为 refresh+resnapshot rev10 后后续 Change2 delta 正常）、revision hook 抛错、返回 undefined、以及首读与末读之间 1→2 变化四种情况；缺失/抛错/变化均无 delta 发布/无半帧。
  - **F5 已整改**：新增 `F5: reset notification lost...` 回归：epoch-1 已交付后执行 store.reset 至 epoch-2 但不发 reset 通知，仅 bounded poll 触发时旧 lease 已 unauthorized → 旧 observer `closed revoked`、清屏 unavailable、无旧帧/旧快照，旧 ViewClient 永久 fence；新观察者通过新 handle 得到 epoch-2 baseline rev3。此路径不会透明恢复旧 observer，而是 fail-closed 关闭，需新订阅获取新 epoch 基线（报告明确残余/取舍）。另加固 `createViewDeltaStore`：校验同步/后续事件 incarnation 与 handle 一致、sequence 严格递增，closed/disposed 后忽略迟到事件，新增 `client delta store hardening...` 回归。首版报告相应表述已在本报告纠正。

## 第二轮独立复核记录与整改（F6–F7，保留历史）

- **第二轮独立复核（非实施者）**：绑定 head `b5f0cbda15da87b6a02f5daf3e255263e8b6f9ef`，确认首轮 F1/F2/F3 与 F4 原始反例全部关闭，正向轨迹/取消隔离/撤权/降级/revision 重试通过；新增阻断项：
  - **F6 high（resnapshot 最后权限钩子在最后 revision 读之后，钩子内撤权仍交付旧基线）**：`finalAuth = safeStill(result,state)` 仍调用可信 `mayRead`/live，旧顺序 verifyRead→revisionFinal→finalAuth→confirmedRevision→commit/emit，在 finalAuth 的 mayRead 返回前撤权+bump 后无 revision/lease 复检，仍提交旧基线。P9c（真实受管 store+ViewClient+createViewDeltaStore）：mayRead#4 计算 allowed=true 后在返回前移除 R-101 并 revision++，初始 observe 仍交付 store ready 旧 R-101@12-18 complete 并渲染旧画面，下一次 poll 才 revoked；在 pendingCheck 注入的对照可被后续 revision 捕获。要求把最后一次可信 `authority.revision()` 读取移到 finalAuth 之后作为提交/emit 前最后外部校验（有效且严格等于确认值），finalAuth 内撤权/变化/缺失/抛错不得 emit；补初始及 poll/refresh/frame 重取路径精确回归。
  - **F7 medium（客户端级授权 watch 在 observer cancel/dispose 后不释放）**：`ensureAuthWatch` 注册到 deltaSource.watch 的客户端级 listener 仅在 applyFence 时退订；普通 handle.cancel/store.dispose 只退订 hub watcher，不释放 auth watch。P8：Snapshot observe+cancel watchers 1→1（added1/removed0）；observeDelta+cancel 后 2→1；连续 25 次 openView→observeDelta→cancel watchers 1→26（added52/removed26），只有手工 revoked fence 才 0。要求按两 hub 活跃 observer 引用计数管理授权 watch（首个观察者注册、最后取消/关闭/失败退订；后续观察可惰性重注册），补 Snapshot-only/Delta/同 view 混合/重复循环 cancel/dispose watcher 归零与可再次观察回归；纠正“cancel 释放资源”声明。
- **第二轮整改结果（已实跑）**：
  - **F6 已整改**：`domains/context/delta-view.ts` resnapshot 保留 finalAuth 的权限/live 复核，但其后**再次**执行 `commitRevision = readAuthorityRevision(record.authority)` 作为提交/emit 前最后外部调用：`status !== 'ok'`（缺失/抛错）或 `value !== confirmed.revisionValue`（finalAuth 内被撤权/推进 revision）均 `failClosed(record,'revoked')`，不写入 delivered/current、不 emit、不落入 Snapshot fallback，旧 ViewClient 永久 fence；只有通过严格相等的最终 revision 才设置 `confirmedRevision` 并提交/emit。verifyRead 后与 finalAuth 前仍保留 revisionFinal 复核。新增/扩展回归 `F6 P9c initial finalAuth...`（真实 managed store+ViewClient+createViewDeltaStore initial，mayRead#3 finalAuth 内撤权+bump：无事件、closed revoked、store unavailable revoked 非 ready 旧画面、旧 view 后续 observe/query 均拒）、`F6 poll/refresh...`（两种重取 finalAuth mayRead#4 注入：已交付 observer 无新 snapshot/旧基线事件，清屏 unavailable revoked、重授后旧 ViewClient 仍拒，仅新观察者可取新基线）、`F6 frame-triggered...`（wrong epoch frame 触发 resnapshot finalAuth mayRead#5：只保留基线+invalidate epoch-mismatch，无替换 snapshot/delta，closed revoked）、`F6 final commit revision read missing/throw...`（初始 resnapshot commitRevision 读抛错/undefined：无 emit、无 Snapshot fallback、closed revoked、store unavailable revoked）。保留首轮 F1–F5 全回归与 reset-poll/store 加固。
  - **F7 已整改**：`capabilities/index.ts` 重构客户端授权 watch 生命周期：以 `activeObservers` 引用计数管理跨 Snapshot/Delta 两 hub 的观察者；`startObserverTracking` 在首个活跃观察者时注册 `watchAuthorization`，返回的 `release` 在最后一个观察者取消/关闭/失败时 `releaseAuthWatch()` 退订并清空计数，后续 observe 可惰性重注册；`applyFence`/generation close 仍立即清零并退订。`trackedSnapshotObserve` 与 `observeDelta` 的代理 `onClosed`、包装 handle 的 `cancel`/`active()` 均在关闭/取消/失败时释放一次且幂等；Delta 初始失败回退 Snapshot 时先释放 Delta 尝试的引用再以 Snapshot 观察者重新注册；观察者回调抛错/撤权 fence 同样释放。新增回归 `F7 client authorization watch is reference-counted...`：验证 Snapshot-only observe/cancel 后 watcher 1→0 并可重新观察；Delta observe/cancel 后 2→0；`createViewDeltaStore.dispose` 后 2→0；失败回退不泄漏；同 view 混合 Snapshot+Delta 共享 auth watch、取消其一保留、两者皆取消归零；invalid-request 拒绝路径不泄漏；连续 25 次 openView→observeDelta→cancel 后 added==removed、current==0 且仍可重新观察；一观察者抛错仅释放自身引用、另一观察者仍活跃，最后取消失零；手工 revoked fence 释放共享 watch 与 hub watcher。`composition/index.ts` 的 managed `delta()` 增加只读 `authorizationState` 委托以便通用受信源/测试通过公开 owner 读取相同 grant 状态；不影响 #60 写/回执/表语义。

## 设计选择、生产端与消费端

### 实际纵向路径

1. **生产端（#60 原子 owner）**：`createManagedWorkNerveRuntime({ deltaDatabasePath })` 打开真实 #60 SQLite Delta owner。`runtime.delta().initialize/grant` 建立唯一流与授权代际；生产写入通过 `runtime.delta().apply(handle, wire)` 以 `decideDeltaSubmission` 校验并原子提交完整九集合 Snapshot 与 receipt。只有 `status === 'applied'` 才向进程内受信 Delta feed 广播原始 wire；`replayed`/冲突/拒绝/撤权不广播，不产生二次通知；`reset` 广播 reset；`grant`/`revoke` 对相关 subject 广播撤销旧授权代际。
2. **受信 feed / handle 租约**：`composition/index.ts` 将内部 delta store 包装为 `ViewDeltaSource`（`open(subject)` 调真实 `openHandle`，`lease.read()` 调真实 `read(handle)`，先验证 handle/grant/streamGeneration 再返回完整 canonical state 与 receipts）。通用 `RuntimePorts.deltaView` 也可注入同形状的可控受信源，用于断流/错流/慢消费者注入；消费端仍走真实 `ViewClient`、真实 #60 `decodeDelta/decideDeltaSubmission` 与真实投影代码。不存在绕过 handle/grant 的读取路径。
3. **真实 ViewClient 消费端**：`ViewClient.observeDelta?(request, observer)` 是 `contracts/view` 的加法可选入口。`domains/context/delta-view.ts` 实现 hub：
   - 先注册 feed watcher，再打开/读取 baseline，避免注册窗口丢唤醒；窗口内到达的 frame 入有界队列，baseline 已含该提交时按精准回执判为 `replayed` 忽略。
   - 消费候选原始 wire 前先读取可信 `authority.revision()` 并与已确认基线 `confirmedRevision` 比较；缺失/抛错/不一致不得发布 delta，而是 fail closed/受权 refresh 重取完整状态。随后调用共享 `decideDeltaSubmission`，授权回调在解码前检查当前 lease/权限；通过后对 staging 后的完整 canonical Snapshot 做版本化投影、权限/可见范围复核、lease 再次读取确认，并在原子提交前再次读取 `authority.revision()`（缺失/抛错/前后变化同样不提交）；全部通过后才**原子替换**本地 canonical state、receipts 与可见结果；随后才同步发布一个含完整可见状态的 `delta` 事件。Snapshot/重取路径在 verifyRead 后再校验 revision，并在最终 `finalAuth`（live/mayRead 复核）之后执行最后一次 `commitRevision = authority.revision()`：必须有效且严格等于 confirmed revision，缺失/抛错/被 finalAuth 钩子撤权或推进 revision 均 fail closed `revoked`，绝不提交/emit 旧基线或落入 Snapshot fallback。
   - 可见内容用与 #64 相同的 `describeViewSnapshotData` 生成 `vs1:` 规范版本与 `sb1:` basis；canonical 内部/隐藏变化只推进本地已应用 revision/receipts，不改变可见版本、不发事件。
   - 错流、旧 epoch、缺依赖帧（`baseRevision` 不等于本地 revision）、旧编码、畸形 wire、同 commit 异摘要/回执冲突、慢消费者有界队列溢出均清空旧队列、发布 `invalidate`（含原因与 previous basis/version/revision）并执行受权完整重取 fresh Snapshot；重取后恢复为 `snapshot`（mode `delta`，reason `resnapshot`），不拼接半帧。
   - 慢消费者：frame 到达入队，下一轮由注入 scheduler 的 `defer` 串行应用；队列达到 `maxQueue` 即丢弃全部待处理旧帧并授权重取；取消令牌/队列 token 拒绝迟到 deferred 回调。
   - 丢 wake：有界 `pollIntervalMs` 定时器每次受权重读完整 store 状态并重投影；发现落后时按可见差分决定 silent 同步（隐藏变化）或 `invalidate reason:'changed'` + 新完整 Snapshot（可见变化）；无变化不产生伪事件。权限 revision 改变时重投影/复核。
   - 撤权：feed 的 subject `revoked` 通知、managed 授权 watch、每帧/refresh/poll 的 lease/当前 `mayRead`/guard 复核任一发现终端撤权都会 latch **ViewClient 级永久 fence**：关闭已存在的 Snapshot 与 Delta hub、清理授权 watch，并在任何后续 `query`/`observe`/`observeDelta` 及惰性 hub 创建前拒绝。仅关闭当前 observer 不足以描述该保证：旧 ViewClient 的全部 API 均永久拒绝，即使随后重新 grant 也不复活；重新授权需要新 ViewClient/新 handle/新 generation/新基线。仅 Snapshot observer 的旧视图在 managed Delta 授权 watch 下收到 revoke/grant 通知也立即 fence（无需等 poll）。客户端级授权 watch 按 Snapshot/Delta 两 hub 活跃 observer 引用计数管理：首个观察者注册，观察者 cancel/close/error/dispose 时释放其引用，最后引用归零（或永久 fence）立即退订 source.watch；后续 observe 可惰性重注册；普通 cancel/dispose 不残留 auth watcher。
   - reset：旧 epoch/stream 加入 retired 集合，hub 丢弃旧 lease 并通过受权 `openHandle` 取得**新 handle** 读取 fresh 新 epoch 基线，发布 `invalidate reason:'reset'` + 新 epoch `snapshot`；旧句柄仍由 #60 store 保持撤销；迟到旧 epoch frame 在授权后分类为 retired 并静默拒绝，不扰动新基线。
   - generation close / connectView disconnect：`createViewClient` generation close 与 `createViewSessions.bounded` stop 信号关闭 hub 记录，分别发布 `generation-closed`/`disconnected`；generation close 同样设置客户端级永久 fence。连接 wrapper 在 disconnect 后永久拒绝旧连接的 observe/observeDelta；旧 handle.refresh/cancel 为 no-op，旧回调不再交付。
4. **用户可见消费端**：`packages/presentation/src/index.ts` 新增纯浏览器安全、`useSyncExternalStore` 兼容的 `createViewDeltaStore(view, request)` 与 `renderViewDeltaState(state)`，经 `@worknerve/dsh-plugin/client` 导出。它不导入 codec/Node；由真实 `view.observeDelta` 驱动，只在事件中接收完整状态：`snapshot`/`delta` 原子替换 `kind:'ready'` 完整可见结果；`invalidate` 转为 `stale` 并保留上一完整状态等待重取；任意 `closed`（尤其 `revoked`）清空为 `kind:'unavailable'` 不保留旧画面。该 store 与 `renderRequirements(view)` 旧 query 路径并存，旧路径未改。

### 版本化映射与启用边界

- 映射版本：`worknerve.rc02-requirements-view/v1`，定义于 `packages/worknerve/src/domains/context/delta-view.ts` 的 `projectRequirementsView`，是完整 rc.2 Snapshot 到既有 `RequirementView` 精简 DTO 的有意投影，**不把 `RequirementView` 冒充完整 rc.2 Snapshot/DTO**。
- 只对 `requirements.read`（非分页）启用：可选 `requirementId` 时按该 ID 过滤；未指定时列出全部获准需求。
- 对每个本 namespace 的 `work.requirement` 实体：先用受信 `mayRead(id)` 过滤未授权记录（未授权行在映射细节校验前跳过，不泄漏其存在/计数）；对已授权行要求非空 string `data.title` 作为 title；要求恰好一个同 namespace 的 `schedule.revision` 实体，其 `data.subject` 与需求 ref（namespaceId/type/id）一致，且 `data.next` **仅为 `kind:'date'` 的 value** 作为 plannedDate。任何 `kind:'instant'`（无论 Z/offset/大小写 t/空格/字面日期前缀）、interval、uncertain 或缺失/多个均视为映射不可证：初始阶段 fail closed/降级，已交付后 invalidate projection-unavailable 并关闭，绝不猜日期或重用旧日期。结果按 `id` 字典序稳定排序。
- 覆盖质量：未指定 `requirementId` 时，仅当 canonical `coverage` 中存在 `scope:'requirements'` 且所有该 scope 记录 `state:'complete'` 才 `coverage:'complete'`；否则 `unknown` 且 quality limitations 为 `['coverage-unknown']`。指定 `requirementId` 时与 #64 单需求快照一致，coverage 为 `unknown`。`coverage` 的 cursor/内部 capabilities 等未投影字段变化不改变可见结果/版本。
- 启用条件：完整 rc.2 九集合 Snapshot（经 #60 store 严格校验）存在且映射可证；协议/codec 仅 `1.0.0-rc.2`/`c08-json-tuple/v1`。无法证明映射时初始阶段不提供 delta，由 observeDelta 回退真实 Snapshot；已交付后的映射失证关闭 `unavailable` 并在 `invalidate reason:'projection-unavailable'` 后清屏/交由调用方降级，绝不发布半帧或伪造日期。
- 授权：delta store handle/grant 是该流的主体授权；装配有 `RuntimePorts.access` 时再与 `mayRead` 交集（fixture 中 A 仅 R-101/R-103，B 仅 R-102）；无 `ports.access` 的纯 delta 装配由 store grant 授权该流内全部需求。对 managed Delta 流，stream 存在但 subject grant 缺失/停用（inactive）时，受信 `authorizeSubject` 返回 revoked 并作为客户端 guard 注入 query/Snapshot authority/fallback：新旧 ViewClient 的旧画面路径全部 fail closed，不能回退到旧 Snapshot；仅无 stream/未初始化/不支持等真正不可用才可回退。`contextRevision`（存在时）在每次帧解码/授权前、最终提交前以及 resnapshot 前后/最终复核，缺失/抛错/变化不得发布 delta。真实企业细粒度授权不在范围。

### 降级 / 回退契约

- 旧 `query`、旧 `observe` Snapshot 契约与默认行为完全保留；`observeDelta` 是 opt-in。未提供 `options.delta` 时，`observeDelta` 直接复用真实 #64 `createViewSnapshotHub`，把 #64 snapshot/invalidate 事件适配为 `type:'snapshot', reason:'fallback'`/`invalidate reason:'changed'`；源有 `watch` 时为 `invalidation` 模式，无 `watch` 时为 `polling` 模式（bounded timer）。
- Delta binding 存在但首次基线前 `unsupported`/`unavailable`/`error` 且尚未交付任何 delta 事件时，自动回退同一 #64 Snapshot hub，产生 `fallback` 事件与一致的完整可见结果；`revoked`/`invalid-request`/`capacity` 等不会错误地伪装回退成功。managed Delta store 已有 stream 时，grant 缺失/停用由 source.open 返回 `unauthorized`、authorize guard 返回 `revoked`，不再折叠为可回退 unavailable，因此撤权/无 grant 的新旧 ViewClient 都不会通过 fallback/Snapshot 显示旧画面；仅真正 no-stream/未初始化/不支持/首次故障才允许回退。
- 交付后的 Delta 失败（store/source 不可用、lease 失效、映射不可证等）关闭当前观察者并清屏（`unavailable`/`revoked` 等）；不会在同一观察者里把失败帧拼接进旧状态。调用方可重新 `observe` Snapshot，或在新观察者中令 delta 首次打开失败自动回退；测试同时覆盖首次失败与中途失败后的真实复跑。

### 实际生产/消费版本

| 角色 | 实际位置/版本 | 说明 |
| --- | --- | --- |
| 生产协议/codec | rc.2 `1.0.0-rc.2`，`c08-json-tuple/v1` | #60 `@worknerve/contracts/delta` + `delta-store.ts`；流 `stream-view-delta-65` / `view-delta-requirements-65` / `lineage-view-delta-65`，epoch-1 rev7 baseline，epoch-2 reset rev3；baseline generatedAt `2026-12-15T02:00:00Z` 保持至 epoch-2 reset 才变 `2026-12-15T05:00:00Z` |
| 生产写入版本 | 基线 `main c11dbca` + 本分支 `ae712c2`（首版）+ `e3fea17`（第一轮整改 F1–F4）+ `08e81d8`（第二轮整改 F6–F7；`b023e09` 仅测试） | `@worknerve/dsh-plugin/backend` → `@worknerve/core/structure` → composition/delta-store（私有包版本 0.0.0 workspace，无发布 semver） |
| 映射 | `worknerve.rc02-requirements-view/v1` | 版本化纯函数投影；仅 requirements.read 非分页；plannedDate 仅接受 `kind:'date'`，instant/interval/uncertain fail closed |
| 消费端契约 | `@worknerve/contracts/view` 加法类型 `ViewDelta*` + `ViewClient.observeDelta?` | 旧 `ViewClient`/fake 无需实现可选方法；客户端 bundle 仍 2 source inputs，不含 Ajv/codec/Node |
| 可见版本/basis | `vs1:<fnv16>` / `sb1:<fnv16>:<incarnation>` | 与 #64 `describeViewSnapshotData` 同公式（FNV64 非密码学、仅内容版本标识；完整性由 #60 SHA-256 摘要/回执负责）；同一内容 delta 与 snapshot fallback 生成相同 `vs1` 版本 |
| 客户端 store | `@worknerve/presentation/structure` 的 `createViewDeltaStore`/`renderViewDeltaState`，经 `@worknerve/dsh-plugin/client` 导出 | 纯浏览器安全，只消费 ViewClient 已校验发布的完整状态 |

## DD04 / DD09 / XCON 对应

| 权威依据 | 落实 |
| --- | --- |
| DD04 §5 UI Subscribe：authorize → register/wakeup + 一致 baseline（无 lost wake）→ 合法 Snapshot → 严格 base/epoch 的 Delta（仅 view 变化推进）→ 每帧 recheck → client apply atomically；gap/overflow/mismatch → invalidate + fresh authorized Snapshot | `delta-view.ts` hub：先 watch 后 open/read baseline；每帧先 lease+权限再 decide、投影后再复核、原子应用后才发事件；隐藏变化静默；错流/旧 epoch/base 不匹配/溢出/冲突/畸形 → invalidate + 受权完整重取；丢 wake 由 bounded poll 完整重取；测试覆盖注册窗口、丢 wake、逐帧对账。 |
| DD04 §§2–4 / 后台义务独立于 UI | UI 观察者 cancel/overflow/revoke 只释放订阅与队列；#60 store 的事务、receipt 历史与后续 B 授权提交继续；重新打开或新授权基线可见最新持久状态与全部 receipts。 |
| DD09 §7.2.1 ViewClient/ViewStore：每查询/主体/目的地有界 store，同事务原子发布完整 view，不逐集合露中间状态；invalidate/stale 与已知撤权清空；旧代际回调不覆盖；旧句柄不复活 | `contracts/view` 加法 `observeDelta`；`presentation.createViewDeltaStore` 原子替换完整可见 `result`；`invalidate` → stale，`closed` → unavailable 清空；`connectView` stop、generation close、grant/revoke 后旧 incarnation/旧 handle 拒绝且无旧回调。 |
| XCON-27：register/baseline 中间新提交、丢 wake，无 silent lost wake | 测试：watch 注册钩子内提交+通知 → 单次完整新基线且重复帧 replay 忽略；丢 frame/丢 wake 后 poll 恢复完整新状态；无变化 poll 不产生伪事件；隐藏-only 恢复静默。 |
| XCON-28：重复/错 base/gap/旧 stream/slow subscriber/无 push → 原子 apply 或安全 reset/poll，旧回调拒绝，不伪实时、不吞正式 occurrence | 精准重复/乱序旧帧按 receipt replay 忽略；错流/旧 epoch/base mismatch/旧编码/畸形/receipt 冲突/队列溢出 → invalidate 原因事件 + fresh Snapshot；取消的旧 deferred 回调即使被错误调度执行也被 token/cancel 拒绝；旧 epoch late frame 按 retired 静默拒绝；receipts 持久保留。 |
| XCON-29：cache/cursor/frame/receipt 与撤权并发/重授权；每次当前权限，撤权后无新交付，旧句柄不复活 | 每帧解码/授权前与最终提交前重检 `authority.revision()`（对比 `confirmedRevision`），并读 lease/当前 `mayRead`/live，投影后再复核；策略撤权在 poll/frame 关闭 `revoked`；store revoke/grant 通过 feed 通知与 managed 授权 watch 立即客户端级永久 fence，reset 经新 handle 迁移；旧 ViewClient 全部 API（含未创建惰性兄弟 hub）永久拒绝，重新授权需新 ViewClient/新 handle/新 generation/新基线；managed grant 缺失/inactive 时新 ViewClient 也不能 fallback 旧 Snapshot；旧画面由客户端 store 清除并拒绝迟到事件。 |

## 公共入口与改动文件

| 文件 | 改动 |
| --- | --- |
| `packages/contracts/src/view.ts` | 加法定义 `ViewDeltaInvalidationReason`、`ViewDeltaSnapshot`、`ViewDeltaFrame`、`ViewDeltaEvent`、`ViewDeltaObserver`、`ViewDeltaHandle`、`ViewClient.observeDelta?`；原 `query`/`observe`/`ViewSnapshot*` 保持兼容。 |
| `packages/contracts/README.md` | 新增 #65 opt-in Delta 生命周期与边界说明。 |
| `packages/worknerve/src/domains/context/delta-view.ts` | 新增版本化投影（仅 `kind:'date'`）、`ViewDeltaSource/Lease/Authority` 受信端口（含可选 `authorizeSubject`）、有界 hub（队列/调度/重取/撤权/reset/poll/fence）；帧前/最终提交前 revision 复核与 `confirmedRevision`；resnapshot 在 verifyRead 后及 `finalAuth` 之后（作为提交/emit 前最后外部校验）再次读取 revision，finalAuth 内撤权/变化/缺失/抛错均 fail closed revoked 不 emit。 |
| `packages/worknerve/src/domains/context/snapshot.ts` | 仅导出既有 `deepFreeze`/`contentHash`/`describe` 的命名版本 `deepFreezeViewValue`/`viewContentHash`/`describeViewSnapshotData` 供 Delta hub 共用同一版本公式；行为/断言未改。 |
| `packages/worknerve/src/capabilities/view-delta.ts` | 新增 `createViewDeltaResolver`，严格请求校验，仅映射 `requirements.read`，受信 mayRead/live/revision 复核。 |
| `packages/worknerve/src/capabilities/index.ts` | `ViewClientOptions.delta?/authorize?/watchAuthorization?`；客户端级永久 `fenceReason` 在任何惰性 hub/查询前拒绝两侧 API；`observeDelta` 初始失败自动回退真实 Snapshot，但永久 fence/授权拒绝不 fallback；撤权时同 ViewClient 全部 API 永久拒；**第二轮 F7** 以 `activeObservers` 引用计数管理客户端授权 watch，代理 onClosed/包装 handle cancel/active/失败/回退/永久 fence 时退订，后续观察惰性重注册；观察者取消不再残留 auth watcher。 |
| `packages/worknerve/src/capabilities/view-snapshot.ts` | Snapshot/context authority 接受可选受信 `authorize` guard（revoked/unavailable 在读取/交付前后 fail closed），managed Delta 授权失效时旧/新 ViewClient 的旧 Snapshot fallback 不显示旧画面。 |
| `packages/worknerve/src/capabilities/view-sessions.ts` | 包装/转发 `observeDelta` 的 incarnation/stop/disconnect/取消/资源释放与 denied fail closed。 |
| `packages/worknerve/src/composition/index.ts` | `RuntimePorts.deltaView/delta`、`assemble` 注入 delta resolver、受信 `authorizeSubject` guard 与授权 watch；managed runtime 仅在配置 `deltaDatabasePath` 时启用 managed Delta source；真实 #60 source/lease 区分 no-stream/unavailable 与 inactive(unauthorized)，apply/reset/grant/revoke 通知；managed wrapper `observeDelta`；`delta()` 增加只读 `authorizationState` 委托供受信 guard/watch 使用。 |
| `packages/worknerve/src/infrastructure/delta-store.ts` | 加法只读 `authorizationState(subject)`（active/inactive/no-stream/unavailable），区分 grant 缺失/停用与无流；不暴露 handle/SQL/快照字节，不单独授予访问。未改 #60 既有表/写/回执/授权语义。 |
| `packages/presentation/src/index.ts`、`packages/dsh-plugin/src/client/index.ts` | 新增浏览器安全 `createViewDeltaStore`/`renderViewDeltaState` 并导出；旧 `renderRequirementView` 未改；新增 incarnation/sequence/closed/disposed 迟到事件加固，仍无 Node/codec。 |
| `tests/fixtures/view-delta.mjs` | 公开合成 rc.2 完整九集合 baseline/change1/change2/hidden/reset/coverage-partial/unmappable wire、五种合法 instant schedule 变体、独立字面预期、access 与 #64 fallback source。 |
| `tests/integration/view-delta.test.mjs` | 31 个端到端/故障/降级/竞态/两轮复核整改回归测试（含 F1 P1a/P1c/P1d、F2 P5、F3 instant 五形式、F4 P2/revision throw/undefined/中间变化、F5 reset 丢失 poll/store 加固；F6 initial/poll/refresh/frame finalAuth mayRead 注入撤权+bump 与 commitRevision 缺失/抛错；F7 watcher 引用计数/混合/失败/fence/25 次循环）；保留全部旧测试。 |
| `docs/reports/WN-M3-VIEW-DELTA.md` | 本报告。 |

未改冻结协议/参考/Atlas/设计资产/CI/根配置/锁/依赖；未新增依赖；architecture inputs 与 client bundle 输入未变。

## 合成轨迹、独立预期、快照差分与断流注入

### Fixture 与独立字面预期

`tests/fixtures/view-delta.mjs` 的 canonical 文档全部通过真实 #60 store `initialize`/`apply`（含九集合 schema、语义闭合、严格摘要/回执）。预期可见结果直接字面写出，不调用生产投影生成：

| 轨迹点 | canonical 变化 | 独立全量预期（A，除非注明） | 实际观察 |
| --- | --- | --- | --- |
| Baseline epoch-1 | Snapshot rev7，generatedAt `2026-12-15T02:00:00Z`，coverage complete | `R-101 Release preparation · 2026-12-18`，coverage complete | `snapshot` baseline rev7，`deepEqual` 通过 |
| Change1 commit `view-commit-1` | `7 -> 10`（合法跳号），更新 R-101 schedule `next 2026-12-18→2026-12-20`，同时只改 capability coverage/cursor 内部字段 | `R-101 Release preparation · 2026-12-20`，coverage complete | `delta` frame seq2 base7 rev10，`deepEqual` 通过；内部字段不另发事件 |
| Change2 commit `view-commit-2` | `10 -> 12`，单批原子更新 R-101 title/assertion/resolution/evidence/event/schedule 并新增授权需求 R-103 及其 evidence/assertion/resolution/event/binding/relation；更新 coverage cursor | 稳定排序两行：`R-101 Release ready · 2026-12-22`、`R-103 Pilot rollout · 2026-12-24`，coverage complete | 一个 `delta` frame seq3 base10 rev12，完整两行原子到达；未出现只含 R-103 或旧 R-101 的半帧，`deepEqual` 通过 |
| Hidden commit `view-commit-3-hidden` | `12 -> 13`，更新未授权给 A 的 R-102 实体/plan/assertion/resolution/evidence/event，同时只改内部 coverage/capability | A：仍为 Change2 两行，版本/事件不变；B（仅授权 R-102）：`R-102 Intake review (internal) · 2026-12-28`，coverage complete | A 无事件、版本不变；B 收到 seq2 `delta` base12 rev13，结果 `deepEqual` 通过 |
| Coverage partial `view-commit-coverage-partial` | `7 -> 8`，coverage state `partial` | `R-101 Release preparation · 2026-12-18`，coverage `unknown`，limitations `['coverage-unknown']` | `delta` frame rev8 结果/quality `deepEqual` 通过，`vs1` 版本变化 |
| Unmappable `view-commit-unmappable` | `7 -> 8`，合法删除 R-101 的唯一 schedule.revision 及关系 | 不可证映射：不得输出无日期/旧日期半帧 | `invalidate:projection-unavailable` → close `unavailable`；无 delta；store rev8/receipt 保留 |
| Reset epoch-2 | 新授权 Snapshot rev3，generatedAt `2026-12-15T05:00:00Z`，epoch-2，R-101 schedule `2026-12-30` | `R-101 Release preparation · 2026-12-30`，coverage complete | `invalidate reset` → `snapshot` resnapshot mode delta rev3；旧 handle unauthorized；late epoch-1 frames 无事件 |

### 实际生产→消费版本/事件轨迹（managed #60 store + real ViewClient）

以下为受控时钟下实际运行所得（A observer incarnation=1，B=2；版本由内容决定，basis 含 incarnation）：

| 事件序号 | 类型/原因 | canonical revision | commitId | 可见版本 `basis.version` | basis | 可见结果 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | snapshot baseline | 7 | — | `vs1:6fc6569874aa1412` | `sb1:089b3dc6b6ff3e87:1` | R-101 · Release preparation · 2026-12-18 |
| 2 | delta | 10（base7） | `view-commit-1` | `vs1:c017d0afd065796b` | `sb1:36d087ee7b67ee2a:1` | R-101 · Release preparation · 2026-12-20 |
| 3 | delta | 12（base10） | `view-commit-2` | `vs1:4a0e754e20eee4ef` | `sb1:525d9db726882792:1` | R-101 · Release ready · 2026-12-22；R-103 · Pilot rollout · 2026-12-24 |
| hidden 后 A | 无事件 | 本地静默同步至 13 | — | 与 seq3 相同 `vs1:4a0e754e20eee4ef` | 与 seq3 相同 | 不变 |
| hidden 后 B seq2 | delta | 13（base12） | `view-commit-3-hidden` | `vs1:bbd8f15d955a1a4e` | `sb1:7ed6cdeabd823a86:2` | B：R-102 · Intake review (internal) · 2026-12-28 |

关键 receipt 向量（真实 store 返回）：Change1 `receiptId=dr1:44a5873173d07878bb84ea9f883ce74784c8b6e2fe221e36d611f6a8baad11ac`，`digest=sha256:6b07bff0a8cd05db08a1739b2e1bd125af2e9286b9df43e0991c07063068d6d3`；Change2 `receiptId=dr1:7d7782525959e4f02402f1f5bb983f82bf7cea239c2f230fea64f31c1deccbae`，`digest=sha256:8024d0199667357d3a59b56fa7461306a5cfe56c957cefa4a36ad83ee50cd394`；Hidden `receiptId=dr1:928b551858c709422785a0329ee8b6d7e12275bd2b3a244d9fa4092c29b188e2`，`digest=sha256:54af062fe8571fec2eab0ce9004f9a26e1a10288c3abe215e0411f42c6240aec`。frame 的 `receiptId/digest` 与 store 回执逐字段一致；baseline/Change1/Change2 revision 跳号 7→10→12 在 base 匹配时合法。Presentation store 在 baseline/Change1/Change2 分别渲染为独立预期三行文本，所有历史 `ready` 状态均为对应时刻完整结果（无中间集合状态）。

### 断流/故障注入轨迹与恢复

| 注入场景 | 注入位置/方式 | 实际观察轨迹 | 结论/恢复 |
| --- | --- | --- | --- |
| 错流 workspace 错 | 受控 feed 交付 `workspaceId:'ws-other'` 的合法可解码 frame | `invalidate reason:'stream-mismatch'` → `snapshot resnapshot mode:'delta' rev7`（与 baseline 同 `vs1`），无 delta 事件 | 不拼半帧；授权重取当前完整 store state，随后合法 7→10 delta 正常应用 |
| 旧 epoch | 交付 `accessEpoch:'epoch-old'` frame | `invalidate reason:'epoch-mismatch'` → fresh rev7 Snapshot resnapshot | 无半帧；旧 epoch 数据不进入结果 |
| 缺依赖帧 | baseline rev7 收到 base=10/rev=12 的 Change2 | `invalidate reason:'base-mismatch'` → fresh rev7 Snapshot resnapshot | 区分 C08 合法跳号（base 匹配 7→10 接受）与依赖帧缺失；无半帧 |
| 畸形/旧编码 | invalid JSON；旧裸 key（非规范 tuple）frame | 分别 `invalidate reason:'malformed'`、`reason:'codec-mismatch'` → fresh Snapshot | 解码/校验失败不应用；重取恢复 |
| 摘要冲突 | Change1 已应用并消费后，交付同 `commitId` 异字节/摘要（rev11）frame | `invalidate reason:'digest-conflict'`（previous rev10/Change1 version）→ fresh rev10 Snapshot（结果仍为 Change1 完整状态）；store rev10 仍只有 1 receipt | 未写 store、未拼接；后续 Change2 正常 delta 应用 |
| 回执冲突 | 在受控源 baseline read 中篡改 receipt `receiptId`，再交付原 Change1 wire | `invalidate reason:'receipt-conflict'` → fresh rev10 Snapshot；无 delta | 不把冲突 receipt 当 replay；store 真实 receipt 未改；重取一致 |
| 慢消费者溢出 | `maxQueue=1`，受控 scheduler 尚未 drain 时连续交付 Change1、Change2 | 第二个 frame 触发 `invalidate reason:'slow-consumer'` → resnapshot rev12 直接得到 Change2 完整两行；无 Change1 delta；坏调度器再执行已取消旧 task 无事件；迟到旧 Change1 frame 按 receipt replay 忽略 | 丢弃旧队列，只发布 fresh 完整状态；迟到回调不覆盖 |
| 提交-注册窗口 | `watch` 钩子内提交并交付 Change1 | 仅 1 个 baseline 事件，rev10 已含 Change1 结果；随后 flush 队列 frame 被判 exact replay 无事件；Change2 仍从 rev10 正常 delta 应用 | 注册窗口无 lost wake/重复事件 |
| 丢 wake 可见变化 | Change1 的 frame 通知被丢弃，仅 store 提交 rev10 | 无事件直到 bounded poll：`invalidate reason:'changed'` → `snapshot resnapshot rev10` 完整 Change1 结果；poll 无变化时不再发事件；Change2 正常 delta | 有界轮询恢复一致性，不因旧 `invalidated` 状态产生伪事件 |
| 丢 wake 隐藏变化 | Hidden commit 通知被丢弃 | poll 静默同步 canonical rev13，事件数不变、`vs1` 与结果不变 | 隐藏/内部变化不推动可见版本/不发事件 |
| 撤权（显式 revoke） | Change1 已入队未 drain 时 `store.revoke('A')` + feed revoked | 立即 `closed{reason:'revoked'}`、presentation state `{kind:'unavailable',reason:'revoked'}`；旧队列/迟到 frame 无事件；旧 handle read/apply unauthorized；B 后续提交 Change2 成功，store rev12/receipts=2；`grant('A')` 得 generation 3；旧 ViewClient observeDelta 仍拒绝 revoked、query unavailable；新 ViewClient 新 incarnation baseline rev12 完整 Change2 结果 | 撤权后旧画面清空、不复活；后台 receipt/提交义务不丢；重授权需新句柄/新 generation/新基线 |
| 撤权（策略失权） | A 移除 R-101 授权并 bump revision；分别覆盖 poll 时机与 frame 时机 | poll：无新 delta/事件，`closed revoked`，store 清空；frame：Change1 未应用，无 delta，`closed revoked`；重新授权后旧 ViewClient 仍拒绝 revoked；新 ViewClient 新 incarnation fresh baseline 恢复当前授权行 | 每帧/每轮当前权限生效；旧显示不恢复 |
| 授权代际替换 | 活跃 observer 下 `store.grant('A')` 生成 generation2 | 旧 observer 立即 closed revoked、旧 store handle unauthorized；新 ViewClient/handle authGeneration2 baseline rev10 Change1 完整结果 | 旧代际被 fence，新代际新基线 |
| 流 reset / 旧 epoch | `store.reset(epoch2, snapshot3)` + reset 通知；之后交付 epoch-1 Change1/Change2 late frame | 旧 handle unauthorized；hub 用新 handle 读取 epoch-2：`invalidate reason:'reset'` → snapshot resnapshot rev3 `2026-12-30`；retired epoch-1 late frames 无事件、不覆盖；新 observer 新 incarnation epoch-2 baseline | 旧句柄不复活；fresh epoch 完整基线；迟到旧帧拒绝 |
| 映射不可证 | 应用合法删除唯一 schedule.revision 的 rev8 wire | `invalidate reason:'projection-unavailable'` → close `unavailable`，无 delta；presentation 清空；store rev8 与 receipt 持久保留 | 不拼半帧/不伪造日期；映射不可证 fail closed |
| Delta 不存在/不支持 | 仅配置旧 #64 fallback source（无 deltaView）；分别有 watch 与无 watch | `snapshot fallback` mode `invalidation`/`polling`，结果与 delta baseline/Change1 字面预期 `deepEqual`；更新后 `invalidate changed` + fresh fallback snapshot；无 watch 由 bounded timer 推进 | 真实复用 #64 两条降级路径，结果一致 |
| Delta 中途失败 | 已交付 baseline 后令受控源 `setActive(false)`，提交并交付 Change1 | 当前 observer `closed unavailable`，无 Change1 delta；presentation 清空 unavailable；更新 #64 fallback source 后新 `observeDelta` 首次 delta open 失败自动回退，得到 fallback baseline Change1 完整结果；随后 fallback Change2 更新一致 | 失败不露半帧；可复用 Snapshot fallback 得到一致完整结果 |
| connectView 断开/重连 | `authorizePeer` 连接下 Change1 已入队，`disconnect()`，再同 channel `connectView` | 旧 handle closed disconnected，queued frame 不交付，旧 query unavailable；新连接新 incarnation baseline rev10 Change1 结果；旧 handle refresh 无回调覆盖 | 重连新代际新基线，旧回调拒绝 |
| runtime close / 重启 | Change1 已入队未 drain 时 `runtime.close()`，同库重启 | 旧 closed `generation-closed`，队列/定时器清理，无迟到事件，旧 query unavailable/重试拒绝；重启后 `initialize` 返回 `already-initialized`，持久 rev10/receipt1 可见，新 observer fresh baseline Change1，新写入 Change2 继续 delta 到 rev12 | generation 关闭 fence；持久后台/store 义务保留 |
| 单需求投影 | `requirements.read` + `requirementId:'R-101'/'R-102'` | R-101 仅返回该过滤行、coverage/quality unknown，Change1/2 持续；R-102（A 未授权）无事件、close unavailable | 不因过滤泄漏 R-103 或未授权 R-102 |

## 实际验证命令、环境与结果

环境：Windows `win32 x64`，Node `v26.15.0`，Git `2.45.2.windows.1`，Asia/Singapore 2026-12-15（SGT）窗口内。所有命令工作目录 `D:\itemPerson\dsh-worknerve`；按提示直接调用 `node` 与本地可执行入口，未将 `pnpm` 根脚本作为最终证据。

| 命令 | 退出码 | 最终结果 |
| --- | --- | --- |
| `cd packages/contracts; node ../../scripts/build.mjs`（presentation/worknerve/dsh-plugin 同） | 0 ×4 | 四包构建成功（contracts/view/delta/structure，core/structure，backend/client） |
| `node ./node_modules/typescript-native/bin/tsc -p tsconfig.json` | 0 | 根 typecheck 通过 |
| `node ./node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | 0 | browser typecheck 通过 |
| `node node_modules/vite/bin/vite.js build --config tests/harness/browser/vite.config.mts` | 0 | 15 modules；`index.html 0.41 kB`，CSS `1.65 kB`，JS `222.94 kB`（gzip 70.03 kB）构建成功 |
| `node scripts/check-architecture.mjs` | 0 | Source graph 33 modules / 78 edges；contracts/delta 91 inputs；core/structure 124、dsh-plugin/backend 125；**client 2 source inputs**；全部 pass |
| `node --test tests/architecture/*.test.mjs` | 0 | 36/36 pass（frozen assets/Atlas、bundle/runtime/边界/workflow 策略） |
| `node --test tests/integration/view-delta.test.mjs` | 0 | tests 31 / pass 31 / fail 0 / skipped 0（第二轮整改后最终） |
| `node --test tests/integration/*.test.mjs` | 0 | **tests 340 / pass 340 / fail 0 / skipped 0**（原 309 + 新 31；第二轮整改后最终测试集） |
| `node node_modules/vitest/vitest.mjs run tests/foundation` | 0 | 2 files / 18 tests passed |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | 0 | 8/8 pass |
| `node --test scripts/tests/*.test.mjs` | 0 | 49/49 pass |
| `node tests/harness/main.mjs` | 0 | `A: R-101 Release preparation · 2026-12-18`；`B: R-102 Intake review · 2026-12-21` |
| `git diff --check` | 0 | 无空白错误；最终工作树 clean（报告提交后） |

说明：第二轮整改后最终完整集成 340/340 在 `08e81d8`（整改源码/测试）上实跑；四包构建/根与 browser typecheck/browser vite build/架构检查/架构测试（36/36）/foundation/handover/governance/harness 均在 `08e81d8` 恢复变异后的最终源码与构建产物上实跑通过。`git diff --check` 在报告提交前工作树 clean；报告提交后工作树 clean。未运行 `pnpm test` 聚合命令；上表为直接可复跑入口。未新增/修改依赖、锁、冻结资产、根配置或 CI。

## 关键断言变异测试（临时修改真实生产源，经重建后实跑，最终已恢复）

变异使用 `apply_patch` 临时修改，重建 `worknerve`/`dsh-plugin`（M5 重建 `presentation`/`dsh-plugin`），运行真实集成测试观察失败；随后 `git checkout -- <file>` 恢复，核对 SHA-256 并重建重跑。所有变异均已恢复，工作树无变异残留。**首版 M1–M5 记录保留如下**（当时测试文件为 18 例版本；之后仅新增单需求投影测试、生产源未变）；**第一轮整改新增 M6–M10**（整改后测试文件 26 例版本）。

| 变异 | 位置/临时改动 | 真实失败（退出码 1） | 恢复 |
| --- | --- | --- | --- |
| M1 隐藏变化抑制失效 | `domains/context/delta-view.ts` 的 `previous.canonical === described.canonical` 判等短路改为 `false && ...`，使隐藏变化也发布 frame/推进可见版本 | `view-delta.test.mjs`：tests 18 / pass 17 / fail 1 — `unrelated hidden/internal changes do not advance A visible version or emit; B sees its own visible delta` 失败 | 恢复 `delta-view.ts`（SHA-256 回到 `72663C63F9D6BDF6050CD6290B0BBE0BCEECE36730689FE2BF61E2B0A21E2D6D`）；重建后 18/18 pass |
| M2 仍授权/权限 fence 失效 | `domains/context/delta-view.ts` 的 `safeStill` 恒返回 `'ok'`，绕过已交付/待发布结果的 `stillAuthorized` 复核 | `view-delta.test.mjs`：tests 18 / pass 17 / fail 1 — `policy revocation closes old display on poll/frame and reauthorization needs a new view/incarnation` 失败 | 恢复 SHA-256 匹配；重建后 18/18 pass |
| M3 冲突不触发重取 | `domains/context/delta-view.ts` conflict 分支仅 `return`，不 `handleFailure` | 仅跑 `--test-name-pattern="malformed, legacy codec"`：tests 1 / pass 0 / fail 1 — 摘要/回执冲突断言失败 | 恢复 SHA-256 匹配；重建后全 18/18 pass |
| M4 慢消费者溢出保护失效 | `domains/context/delta-view.ts` 队列溢出判断改为 `false && record.pending.length >= config.maxQueue` | 仅跑 `--test-name-pattern="slow-consumer queue overflow"`：tests 1 / pass 0 / fail 1 — 溢出测试失败 | 恢复 SHA-256 匹配；重建后全 18/18 pass |
| M5 客户端撤权清屏失效 | `packages/presentation/src/index.ts` 的 `onClosed` 改为 `void closed`，不清空可见状态 | 仅跑 `--test-name-pattern="revocation clears display|policy revocation"`：tests 2 / pass 0 / fail 2 — store 仍保留旧 ready 画面 | 恢复 `packages/presentation/src/index.ts`（SHA-256 `7BC5C3B3E4F8CD5B8A7C4623E8A97AE64068CCE7B84C0D95FD1586B846F3CF8C`）；重建后全 18/18 pass |

首版 M1–M5 均为有效变异。第一轮整改新增 M6–M10：

| 变异 | 位置/临时改动 | 真实失败（退出码 1） | 恢复 |
| --- | --- | --- | --- |
| M6 客户端永久 fence latch 失效 | `capabilities/index.ts` 的 `if (!fenceReason) fenceReason = reason;` 改为 `if (false && !fenceReason) fenceReason = reason;`（仍关闭已存在 hub，但不 latch 客户端级永久 fence） | 仅跑 `--test-name-pattern="F1 P1a/P1d|F1 P1c"`：tests 2 / pass 0 / fail 2 — 旧 ViewClient 兄弟 hub 复活/P1c 旧 view 重新得到 delta 基线，两个回归均失败 | 恢复 `capabilities/index.ts`（SHA-256 `A75A594A4F99B484B3CC915D4F84007CCB8D3C33C7A829CDD3F2633F76D0601D`）；重建后全 26/26 pass |
| M7 managed 授权 guard 失效 | `composition/index.ts` 的 managed `authorizeSubject` 改为恒返回 `'ok'`（保留 `open` 的 unauthorized 语义） | 仅跑 `--test-name-pattern="F2 P5"`：tests 1 / pass 0 / fail 1 — revoke/无 grant 后新 ViewClient 旧 Snapshot/query 仍交付，F2 回归失败 | 恢复 `composition/index.ts`（SHA-256 `D1543E4843E368946115E3903FF303948FB898CC8703E9911F5E842261BFF298`）；重建后全 26/26 pass |
| M8 instant 字面日期猜测恢复 | `domains/context/delta-view.ts` 的 `plannedDateFrom` 加回 `kind:'instant'` 取 `value.slice(0,10)` 分支 | 仅跑 `--test-name-pattern="F3:"`：tests 1 / pass 0 / fail 1 — instant 五形式不再闭合拒绝/F3 回归失败 | 恢复 `delta-view.ts`（SHA-256 `E1987B7BF63C592CD1838735B34587E73EAA871D5A3C19824342CDC1A39D2F61`）；重建后全 26/26 pass |
| M9 已确认基线 revision 复核失效 | `domains/context/delta-view.ts` 的 `if (revisionBefore.value !== record.confirmedRevision)` 改为 `false && ...` | 仅跑 `--test-name-pattern="F4:"`：tests 1 / pass 0 / fail 1 — bumpRevision 后 Change1 仍以 delta 发布，F4 回归失败 | 恢复 `delta-view.ts` SHA 匹配；重建后全 26/26 pass |
| M10 最终提交前 revision fence 失效 | `domains/context/delta-view.ts` 的 `processFrame` 最终 `if (revisionFinal.value !== revisionBefore.value)` 改为 `false && ...` | 仅跑 `--test-name-pattern="F4:"`：tests 1 / pass 0 / fail 1 — 首读/末读之间 revision 变化仍提交 delta，F4 回归失败 | 恢复 `delta-view.ts` SHA 匹配；重建后全 26/26 pass |

M6–M10 均为有效变异（真实测试失败，非仅编译/格式失败）。第二轮整改新增 M11–M12：

| 变异 | 位置/临时改动 | 真实失败（退出码 1） | 恢复 |
| --- | --- | --- | --- |
| M11 取消 finalAuth 后最终 revision 外部读 | `domains/context/delta-view.ts` 的 `const commitRevision = readAuthorityRevision(record.authority);` 替换为使用 `confirmed.revisionValue` 的本地常量（不执行最后可信 revision 读取） | 仅跑 `--test-name-pattern="F6"`：tests 4 / pass 0 / fail 4 — initial P9c、poll/refresh、frame 重取 finalAuth 注入均重新交付旧基线/替代基线或未 fence，commitRevision 缺失/抛错也失败 | 恢复 `delta-view.ts`（SHA-256 `3019B09AD7D27F6D131B6FEF114E85100CF1B3729B33843F4F0076C48B9D1D85`）；重建后 view-delta 31/31 pass |
| M12 最后观察者取消不释放授权 watch | `capabilities/index.ts` 的 observer `release` 函数移除 `if (activeObservers === 0) releaseAuthWatch();`（保留计数递减，模拟普通 cancel 不清理 auth watcher） | 仅跑 `--test-name-pattern="F7 client"`：tests 1 / pass 0 / fail 1 — Snapshot/Delta cancel 后 watcher 未归零，F7 回归失败 | 恢复 `capabilities/index.ts`（SHA-256 `C6C5CE94EC329FEA5B36164451E22931E87A15E1553ADF793D1E2FFCF6C4B843`）；重建后 view-delta 31/31 pass |

M6–M12 均为有效变异（真实测试失败，非仅编译/格式失败）。最终恢复后重新构建并跑 view-delta 31/31、全集成 340/340。

## 实现期失败、更正与观察

- 首次临时校验脚本发现忘记在 #60 store `grant('A'/'B')` 时 `openHandle` 返回 unavailable/read unauthorized；补充真实存储所需授权后 canonical baseline/三条 commit 全部 `applied`，fixture 未放宽 schema/回执规则。
- 首版新测试运行 4 个断言失败，均为测试预期/观察对象错误而非生产缺陷：presentation store 历史 `states` 保留各时刻完整状态（Change1 与 Change2 各一，不应都等于最终）；store `revoke` 先把已有 generation 1 递增到 2，再 `grant` 得 generation 3；一处误写 `fresh.events[0].snapshot.reason`（应为事件级 `reason`）；中途 Delta 失败验证中误查旧失败 store 而非新 fallback 订阅的 store。已修正测试并保留/加强原安全断言（首版最终 19/19、全集成 328/328），未降低验收。
- 自审发现并修复一个真实生产缺陷：`resnapshot` 在 poll 检测到可见变化时调用 `emitInvalidation` 会把 `record.invalidated` 置 true，原实现之后未复位，导致后续隐藏-only poll 可能发伪 `snapshot`；已在 fresh snapshot 后复位，并增加 `lost wake` 测试中“恢复后再 poll 无变化不发事件、隐藏-only 丢 wake 静默”断言覆盖。修复后首版全量集成 328/328。
- **第一轮独立复核反例更正（F1–F5）**：首版提交 `0f3b66e` 的 P1a/P1c/P1d、P5、instant 日期前缀、帧路径 contextRevision 反例均被独立复核复现，首版对应报告/实现声明不准确；本报告已按 `e3fea17` 整改源码和 26 例回归重写相关陈述，并保留首轮记录。整改后第一轮新增测试 26/26、全集成 335/335。
- 整改中新增“仅 Snapshot observer 的 managed 旧 view 在 store.revoke 时立即 fence”与“stream 已初始化但无 grant”断言；客户端 store 增加 closed/disposed 后迟到事件、错 incarnation、重复/倒退 sequence 拒绝并新增回归，均通过。
- 变异失败均为预期有效失败，已恢复/重建/复测，无未恢复失败。
- **第二轮独立复核反例更正（F6/F7）**：首轮整改 head `b5f0cbd` 的 P9c finalAuth 后撤权仍交付旧基线、P8 客户端授权 watch 在普通 cancel/dispose 后残留反例被独立复核复现，首轮报告“cancel 释放资源”等声明不完整；本报告已按 `08e81d8` 整改源码和 31 例回归重写相关陈述，并保留两轮复核记录。第二轮整改后最终新测试 31/31，全集成 340/340（原 309 全保留通过），架构检查通过、架构测试 36/36、foundation 18/18、handover 8/8、governance 49/49、harness 通过、根/browser tsc 与四包构建通过、browser vite build 15 modules 且 client bundle 仍 2 输入。

## 未测项、残余限制与回退

**未运行 / Not Run（不在本次证据或范围）**

- 真实 DSH 宿主、真实跨进程 IPC/EventSource/网络 push、真实断网/重连传输、真实浏览器中的事件驱动 Delta UI 集成：**NOT RUN**；本交付为合成数据 + 实际服务端 `ViewClient`/客户端 store 代码，进程内受控 feed 不冒充真实宿主传输可靠性。浏览器 harness 仍沿用旧 `query` 路径，仅通过 browser tsc + vite build + 旧 harness 回归。
- 真实企业数据/凭据/适配器/权限、#10 封存域/PR #21、真实业务写入、发布部署、完整生产 SDK、M3 阶段/产品验收：**NOT RUN / 不在范围**。
- 首轮独立复核（head `0f3b66e`）与第二轮独立复核（head `b5f0cbd`）均确认 **NEEDS_REVISION**（见上两节记录）；第二轮整改后的第三轮独立复验、合流评审、PR ready/merge：**待协调者组织，当前 Unknown/pending**；本报告与测试通过不等同独立 PASS 或验收。
- Playwright 交互浏览器套件、长时间/高吞吐性能压力、跨进程多写者并发基准、完整公开 validate.py/Python 差分：**NOT RUN**（本任务未改 #60 校验语义；新投影/路径为合成规模验证）。

**残余限制/设计取舍**

- 仅启用 `worknerve.rc02-requirements-view/v1` 的 `requirements.read` 非分页（全量或单 `requirementId`）。`requirements.context.read`、分页 selector/continuation、R-101 M2 直连 `r101View`/`r101()` 及旧 `query`/`observe` 默认均维持 Snapshot/invalidation/polling，不消费 Delta，不宣称完整 rc.2 DTO 或 Context Delta。
- 投影的 plannedDate **仅接受**每个获准需求恰好一个 `schedule.revision` successor 的 `next.kind === 'date'`；任何 `kind:'instant'`（包括同 instant 的合法 offset/Z/小写 t/空格形式）、interval/uncertain、缺失/歧义均拒绝投影（初始 fail closed/可降级；中途 `projection-unavailable` 关闭），不会猜日期或重用旧日期。若真实数据仅以 instant 表达计划日期，该视图会降级/关闭，需将来明确版本化映射而非放宽 v1。未授权记录在映射前过滤；映射不覆盖所有 rc.2 字段/关系级权限/任意视图。无 `ports.access` 的纯 delta 模式按 #60 grant 授权整条流，不替代真实企业细粒度授权。
- 传输为进程内受信源 + 客户端 scheduler；`pollIntervalMs` 轮询仅提供有界恢复，不是实时性 SLA。丢 wake 恢复为 fresh Snapshot，非重传原始丢失帧；真实网络多实例/持久订阅 cursor 未实现。带 reset 通知时 hub 丢弃旧 lease 并通过新 `openHandle` 自动取得新 epoch 基线；**若 reset 通知丢失仅靠 poll 发现**，旧 lease 已 unauthorized，hub 选择 fail-closed 关闭旧 observer `revoked` 并要求新订阅取得 epoch-2 基线（不会透明恢复旧 observer，已由 F5 回归验证）。旧 handle/旧回调永久失效；撤权后的重新授权必须新建 ViewClient/观察者，不复用旧页面。
- Delta 中途失败关闭当前观察者；自动 Snapshot 回退只发生在首次 Delta 接受前（`unsupported`/`unavailable`/`error` 且尚未发 delta 事件）。中途失败后的降级需要调用方重新 `observe`/新 `observeDelta`（若仍初始不可用会自动回退）；不会在同一观察者内混用 delta 与 snapshot 事件。回退真实依赖 #64 的 `source.cut/head` 与授权端口。
- 受管 Delta stream 已存在而 subject grant 缺失/停用时，新旧 ViewClient 的 `query`、`observe(read)`、`observeDelta`（含 fallback 配置存在）都 fail closed/`revoked`，不会退回旧 Snapshot；仅真正 no-stream/未初始化/不支持/首次故障才允许 fallback。仅 Snapshot observer 的旧 view 在 managed Delta runtime 中通过授权 watch 在 revoke/grant generation 替换时立即 fence；若仅在普通通用源上使用 `observe(read)`（无 Delta binding），行为仍为原 #64 Snapshot/invalidation/polling 语义，不新增 Delta gate。
- 帧路径每帧在解码/授权前与最终提交前读取 `authority.revision()` 并对比 `confirmedRevision`/前读；缺失/抛错/变化不得发布 delta，改为 fail closed 或受权 refresh 重确认完整基线（新增 `invalidate reason:'refresh'` 事件类别）。`vs1` 仍是 FNV64 内容标识，revision 变化但内容相同的新快照保持相同 `vs1` 版本；客户端需以事件/basis 序列处理重确认而非把 `vs1` 当作授权代际。
- **F6 残余/可信只读前提**：resnapshot 的最终顺序是 `finalAuth`（live/mayRead 复核）→ 最后一次可信 `authority.revision()` 读取（提交/emit 前最后外部调用）→ 严格相等后原子提交/发布；因此 finalAuth 的 mayRead 钩子内撤权、丢 revision、抛错或推进 revision 都不会交付旧/新替代基线，而是 fail closed revoked/fenced（无 Snapshot fallback）。该保证依赖受信 authority/live/mayRead/revision 为同步只读栅栏：若恶意钩子在返回后才异步/在另一线程修改权限且不反映到 revision、或最终 revision 返回后并发写入，则单线程软件无法在无事务/无锁边界内再捕获；真实宿主/多线程数据库一致授权需事务快照/可信 fence（不在合成范围，未实现）。`vs1` 内容相同而 revision 变化时仍由事件/重确认区分。
- **F7 残余/生命周期**：客户端级授权 watch 按活跃 observer 引用计数注册/退订，cancel/close/error/dispose/回退均释放，后续观察可重新注册；watcher 计数不包含 Snapshot hub 自有的 fallback source watcher（那是 #64 既有机制，也在 handle.cancel 时由 hub 退订）。若调用方永远不 cancel/dispose/关闭观察者且 view 一直存活，则其 observer 仍属活跃，auth watch 按设计保留；永久 fence 或 runtime close 会清理全部。该引用计数是 ViewClient 进程内生命周期，不持久化；不存在后台订阅义务被 cancel 影响（#60 store receipts/提交独立）。
- `vs1:` 为与 #64 一致的 FNV64 非密码学内容标识，`sb1:` 绑定 query/version/incarnation；完整性/幂等由 #60 SHA-256 摘要与 receipt 负责。receipt/回执只保留在 #60 store；UI hub 不持久化消费 cursor/watermark，重启/重连从当前授权 durable state fresh baseline。UI cancel 不撤销 store grant，但也不丢 store receipts/后台提交；受管 store handle 只在 grant/revoke/reset 撤销，长期多次打开会累积 handle 行（继承 #60 owner 设计，未改表结构）。
- 浏览器 store 是纯数据/状态消费层，已加固 incarnation/sequence/closed/disposed 迟到事件拒绝；未接真实 DOM/React Delta 渲染或真实宿主 bridge，未修改浏览器 harness 旧查询界面。未新增依赖、表、schema 迁移、根/CI/冻结资产修改；`delta-store.ts` 仅新增只读 `authorizationState`，#60 既有写/回执/表结构语义保持不变。

**回退入口**：本分支为纯加法（新可选 `observeDelta`、新文件/端口/类型、presentation 新函数导出、受信内部 guard/watch 与只读 `authorizationState`；无持久迁移/依赖/冻结资产变化）。如需回退，可反向撤销本分支提交（`ae712c2`、`b023e09`、`7c25c63`、`0f3b66e`、`e3fea17`、`b5f0cbd`、`08e81d8` 及本报告提交）恢复 `c11dbca`；调用方停止调用 `observeDelta` 即回到原 `query`/`observe` Snapshot 路径，既有 #60/#64/M2 行为与数据无需迁移或清理。

## 独立复核与下一步

- 首轮独立复核（非实施者）：绑定 head `0f3b66e` 判 **NEEDS_REVISION**（F1–F5，保留记录见上）。
- 第二轮独立复核（非实施者）：绑定 head `b5f0cbd`，确认首轮 F1/F2/F3 及 F4 原始反例全部关闭、正向行为通过；新增 F6/F7 判 **NEEDS_REVISION**（保留记录见上）。
- 第三轮独立复验：**待协调者 `lead` 组织未参与实施的新上下文执行，当前 Unknown / pending**；独立复核链接/PR 评论待其登记。本报告不预签 PASS、验收、合流或 ready。
- 下一步：协调者核对草稿 PR [#91](https://github.com/LordVenatagon/dsh-worknerve/pull/91)、base/新 head 与本报告，组织独立复验与可能整改；按有效委托决定合流/阶段交付。实际 final head SHA 见本会话最终交棒与 GitHub PR。
