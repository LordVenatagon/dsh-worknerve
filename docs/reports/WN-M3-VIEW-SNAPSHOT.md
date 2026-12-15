# WorkNerve #64 · M3 授权视图快照、失效重取与取消生命周期 · 交付与验证报告

## 任务、授权、基准与候选状态

- 任务：`WN-M3-VIEW-SNAPSHOT` / [#64](https://github.com/LordVenatagon/dsh-worknerve/issues/64)，父目标 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2)；已登记 intake：[issue #64 comment 7721274742](https://github.com/LordVenatagon/dsh-worknerve/issues/64#issuecomment-7721274742)。
- 授权：[常设授权 WN-STAGE-CONTINUE-20261215-r1](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7719924098) 已启动 M3，按 GOV-001 §3.1 / PR #87 连续交付规则与 AGENT-ENGINEERING §8.2 接续；M2 #49 阶段验收通过为前置。真实企业/凭据、封存 #10/PR21、真实宿主外发、发布/部署、完整 Delta、阶段/产品验收不在范围。
- 执行身份：DSH 工程入口协调者 `lead` 委派的独立实施会话 `view-snapshot-implementer`；尝试 `m3-view-snapshot-01`；单一实施写入线；分支 `codex/m3-view-snapshot`；工作区 `D:\itemPerson\dsh-worknerve`。
- 起始基准：`main` = `fa47b389a16b724c8354d3b4765b01071db5eecc`（#61 PR #86、#62 PR #88 合流后，工作区 clean）；开工、首版验证与本次整改验证时 SGT 2026-12-15 10:34 起至交付时均在 02:00–20:00 执行窗口内。
- 首版候选（已被独立复核打回）：实现 `1b2e69637a0c025db73253fc776624884f602b61`；测试/fixture `6d60be3014104db7ae0fee7e4c0509e3ef46a845`；报告 `1ed9da3caed80ae666afc83a9c0bb20d25ded0db`。独立复核者绑定 base `fa47b38` / head `1ed9da3` 判 **NEEDS_REVISION**（F1 High 最终授权窗口缺后置 fence；F2 High 隐藏高频提交可观察 `closed{unavailable}`；F3 low 静态畸形隐藏记录与 FNV/incarnation）。
- 第一次整改候选（已被第二轮独立复核打回 F1 残余）：修复 `f60c5bc65dcdcf31f7919f6ae23ddaf9cbf32396`；回归/fixture `76ceccfdda08f193ee28a4ab8ca5de4989fc9eb4`；报告 `87f9240edc5c11d900e45ae9b4bfd29b88419eea`。第二轮独立复核确认 **F2、F3 已修复**、正向 L1/L2/L3 全 PASS，但 F1 仍未关闭（High，F1-a Requirements 最终确认读取内部漏栅栏；F1-b Context `confirmTail` 最终 mayRead/version 读后无 revision 复读；F1-c `finishTail` 循环未收敛仍返回 ok）。
- 本次（第二次且最终整改）候选（同一分支/PR #89）：修复实现 `1bd636b2ace44641f73f09b59376ade45ffa60df`；新增精确窗口回归/fixture `5e570ff8466ca5287b32df2c200b6457e0829ab4`；本报告提交位于其后。**最终候选 head = 包含本报告的 `codex/m3-view-snapshot` 提交**，精确 SHA 以交付回执与草稿 PR head 为准（未合入 main）。
- 状态：`review-ready`（仅实施方自测与第二次整改交付；两轮独立复核均为 NEEDS_REVISION，**第二轮整改后的独立复验仍待未参与实施的新上下文执行**；本报告不签发 PASS、M3 阶段验收或产品验收）。

## 原目标与本次交付

现有 `ViewClient` 只有 `query(request, signal?)` 与 `onClose(listener)`。本次在不改变旧查询、分页、关闭通知和 `openView`/`connectView` 语义的前提下，为真实 facade 增加**可选、加法**的快照观察生命周期：

`authorize → register wake (or polling) → consistent cut read → recheck head/fence → deliver authorized snapshot → invalidate + fresh authorized snapshot (or terminal closed) → cancel/disconnect/revoke/expire releases only that subscription`

- 默认**不启用 Delta**：只交付 `invalidation` 或显式 `polling` 下的完整授权快照；不发送 raw journal、部分 mutation 或伪造的宿主 EventSource。没有证明可靠跨进程 push 前，即使存在进程内 wake，也始终保留有界轮询作为丢唤醒安全网，并在 `freshness` 中明示 `pollIntervalMs/maxStalenessMs`。
- 每个快照带不可变 `basis`（`query`、`basis`、`version`、`incarnation`）、`quality{coverage,limitations}`、`mode`、`freshness` 和**完整**授权 `result`（未分页的 `requirements.read` 或 `requirements.context.read`）。公开 `version/basis` 只由授权投影与质量内容决定，隐藏或未授权变化不会改变版本、序号、计数、资源或终止状态。
- 取消/断线/撤权/过期/容量/异常均 fail closed，并释放该观察者的 wake 监听、延时刷新任务、轮询 timer 和观察者槽位；R-101 持久表在 UI 取消后保持完整，未新增表、未改旧写路径。
- **整改后的捕获/校验协议（替代首版“固定三轮尝试 + 全局 head 稳定”实现）**：
  1. **授权投影确认切点**：每次捕获读取至多 `CUT_CONFIRMATIONS(3) + maxCaptureAttempts` 个一致切点，只有连续 3 个切点的 `canonical(result+quality)` 完全相等才接受最新切点为 pending，并读取其后 durable head 作为基线。隐藏记录、未授权记录、已授权非投影字段（如 `internalNote`）或其他主体授权变化可推进 head/wake，但不改变规范授权投影；它们不再消耗/耗尽 capture attempts。若此前已读 pending 的授权范围在重读时丢失（`stillAuthorized` 为假）或切点返回 revoked，句柄立即永久 `revoked`，不会静默缩成新快照后再复活。只有**授权投影在每次 cut 都变化**导致读预算耗尽才 `closed{unavailable}`。
  2. **校验轮次（最多 4 轮，第二次整改重写）**：每轮顺序执行 `stillAuthorized(已交付范围) → stillAuthorized(pending) → authorize(live/revision) → 再次权限复核 → head → 新的一致切点确认 → 切点后权限复核 → authorize(live/revision) → 权限复核 → head`。任何切点与 pending 的 canonical 不一致都不得交付旧 pending，必须 `restart` 重新确认切点；若 pending/已交付范围失去权限则立即 `revoked`。每次完整完成一轮即累计 `confirmations += 1`，并记录 `sawInstability`（head/wake 不稳定只用于判定后续确认阶段是否必须严格 head 稳定，不再用 clean/neutral 相互重置）；完成 2 轮才进入终尾。因此交替 hidden/visible 若导致 canonical 变化会 `restart` 并在有界 attempt 内耗尽时静默保持 active，不会未确认返回 ok；隐藏-only 竞争（即使交替）可累计到 2 轮并由投影中性确认路径交付且与控制世界资源统计一致。校验读预算耗尽时保持 active、无 closed/events，由既有轮询 timer 在 TTL 内静默重试。
  3. **终尾与最终确认（第二次整改闭合）**：终尾最多 4 轮，每轮 `权限复核 → authorize(live/revision) → 权限复核 → headBefore → 新一致切点 → authorize(live/revision) → 权限复核 → headAfter`；任何 canonical 变化/撤权即 restart/revoked。完成 2 轮后**绝不直接返回 ok**，进入显式确认阶段：
     - **Requirements**：固定执行 2 个确认轮，每轮 `checkPermissions(pending) → headBefore = head() → 新的一致切点 readPending（canonical 必须等于 pending，否则 restartOrRevoked）→ checkPermissions(新结果) → headAfter = head()`。终尾/校验全程未出现不稳定的严格清洁路径若在确认轮出现 head/wake 不稳定则立即 `restartOrRevoked`，不交付旧 pending；已观察到投影中性竞争的非严格路径继续以两个 canonical 相同的 fresh read 确认，兼容隐藏高频提交。两轮后执行**最后的外部调用** `safeAuthorize()` 的可信 `contextRevision` 读取（`authorize()` 内含 live/generation/current 检查）：任何 `revoked` 立即关闭；revision 不等于本次 attempt revision 即 `restartOrRevoked`（旧 pending 失权则永久 revoked）；相等才返回 ok，随后 refreshRecord 只做注入时钟的 TTL 检查并同步交付，不再调用权限/数据源。权限/版本/head 钩子中的撤权/提交会改变受信 revision/head，从而被该最终 revision 读取或 head/canonical 确认捕获。`finishTail` 循环未达到确认门槛时返回 `exhausted`，不会返回未确认 ok。
     - **Context**：调用 `confirmTail(expected, expectedRevision)`；函数签名新增本次 attempt 的 `expectedRevision`。内部先执行两轮 `source.version（必须等于 lastSourceVersion）→ policy.mayReadRequirement + 全部已交付 resource 的 mayReadResource → 再次 source.version → 再次权限复核`；任一版本变化返回 `changed`，权限丢失返回 `revoked`。随后检查 live，最后的外部调用为可信 `policy.revision()` 读取，必须有效且严格等于 `expectedRevision`，否则返回 `changed`/`unavailable`；相等才 `same`。`finishTail` 对 `changed` 走 `restartOrRevoked`（旧 pending 失权即 revoked），对 `revoked/closed/unavailable` 直接 fail closed，不交付旧结果。因此最终 `mayReadRequirement` 钩子内的撤权/提交或最终 `source.version` 读钩子内的提交都会被最后一次 revision 读取（受信 revision 随授权/上下文提交推进）捕获；不再以 `source.version` 或 `mayReadRequirement` 作为最后外部动作。
     - **受信只读回调前提**：`mayRead`、`stillReadable`、`source.cut`、`source.head`、`source.version`、`contextRevision`/`policy.revision` 被要求为可信只读观察；尤其最后的外部 `contextRevision`/`policy.revision` 读取必须是纯读，若其自身在返回值后写入权限/数据属于违反契约的欺骗性策略，不在纯域同步栅栏保证范围内。同步栅栏保证的是：在受信只读回调只观察/模拟并发提交（写入发生在回调内部的测试钩子中、并在返回值后生效）时，最终 revision/head/canonical 确认能捕获其影响；最后一个纯读回调之后再无任何外部调用。

### 对首版报告陈述的撤回与更正

- **撤回**：“校验循环在 cut 前后、授权钩子和已交付范围复核之后继续读取 head 与 revision……最多尝试仍竞态则 fail closed”以及“授权钩子内触发的撤权会被最终 fence 丢弃”的普适表述。独立复核证明首版在最终 pass 的最后 `stillAuthorized`/最后 `revision`/最后 `head` 钩子后缺少后置 fence，丢 wake 时可交付已撤权/旧快照；该结论已被 F1 推翻。整改后仅对下述新协议与新回归测试覆盖的窗口声明保证。
- **撤回**：“隐藏变化不会改变任何可观察生命周期”的首版证据不足表述。首版以全局 head/wake 判不稳定，隐藏高频提交会耗尽 `maxCaptureAttempts` 并产生 `closed{unavailable}`（F2）。整改后以授权 canonical 投影稳定性为准，新增完整对照（events/closed/active/timer/deferred/listeners/cut/head/mayRead/revision 资源计数）证明隐藏-only 提交在初始与重取均与控制世界一致。
- **第二轮复核推翻并撤回**：第一次整改报告声称“最终确认 fence 已覆盖最终确认窗口/所有最终 stillAuthorized、revision、head 窗口已关闭”的表述不成立。第二轮独立复核在 base `fa47b38` / head `87f9240` 上确认 **F2、F3 已修复、正向 L1/L2/L3 全 PASS**，但指出 F1 新残余：**F1-a** `finishTail` 最终 `confirm = readPending(...)` 后无权限/revision/head/wake 复检，在最终确认 cut#8 的最后 mayRead#52 撤权/提交可先交付旧结果；**F1-b** Context `confirmTail` 以可钩 `mayReadRequirement` 收尾后只读 source.version，无 revision/head 复检，最终 mayReadRequirement#53 撤权或在最终 version 读钩子提交会交付旧结果；**F1-c** `finishTail` 循环自然结束后即使未达 clean/neutral 阈值也 `return ok pending`，交替不稳定可跳过确认直接返回。以上表述全部撤回；本次按新协议与新回归重新实跑后才声明对应窗口保证，仍不预签独立 PASS。
- **第二次整改中更正的测试缺陷**：首轮部分最终窗口回归的自定义包装器在调用原始 `cut/mayRead/head/contextRevision/version` 之前注入提交，模拟的是“值捕获前”而非评审反例的“值返回后”并发。已在所有 F1 包装器中改为先调用原始只读函数取得返回值、再在返回前注入撤权/提交（与 `viewSnapshotFixture` 的 barrier 语义一致），重新实跑全部 134 例；未通过“提前改写”来掩盖竞态。
- **更正 F3**：① `capabilities/view-snapshot.ts` 不再在权限过滤前拒绝缺失/畸形 id 的隐藏记录；隐藏畸形记录被忽略，授权 id 对应记录缺失/字段畸形按 `readRequirements` 语义降为 `coverage:'unknown'`，不终止订阅；仅 `cut.ids/records` 非数组等结构损坏才 fail closed。② `rejectViewSnapshot` 使用 `incarnation: 0` 且不推进计数器，被拒绝/容量满/无效请求不再消耗代次；**仍保留**：被接受的观察者（含其他主体）共享进程全局单调计数，所以新观察者 `incarnation` 仍可能间接反映同进程内其他**已接受**观察者的总数；`version/basis` 仍使用非密码学 FNV-1a 64 位内容哈希（只用于内容版本/展示与静默比较，变化判断用完整 canonical 字符串，不作授权/防伪令牌或缓存键）。这是低风险已披露残余限制，后续可改 per-reader 随机不透明代次。

## 设计对应（DD04 §5 / J03 / XCON-27 / XCON-29 / J04 M3）

| 原文要求 | 本次实现与证据 |
| --- | --- |
| DD04 §5、STRUCTURE J03、XCON-27：先注册 wake 再读一致切点，复核 durable head/fence，注册窗口提交不丢 | 观察者先登记到 hub、再注册 wake（`watch`/进程内 store wake，或无 wake 时明确 polling）；随后按上述“授权投影确认切点 → 校验轮次 → 终尾 → 两轮显式最终确认 → 最后可信 revision 读取”协议读取。授权数据变化（cut/mayRead/head/revision/cut-projection 钩子、确认 cut/version 钩子）一律使旧 pending 失效或触发撤销，绝不交付旧 pending。`tests/integration/view-snapshot.test.mjs` 覆盖：首版 5 个初始窗口 × {wake, 丢 wake}+4 个重取窗口；第一次整改 12 个 Requirements+12 个 Context 最终 still/revision/head 子测试；第二次整改新增 **F1-a Requirements 精确确认窗口** 初始/重取 × {cut#8(首确认), cut#9(末确认), may#54/#86(首确认 cut 末投影), may#61/#97(末确认 cut 末投影), may#63/#101(末权限复核), head#13(最终 head)} × {提交, 撤权} × {dropWake, wake-normal}=**48 例**，以及 **F1-b Context 精确确认窗口** 初始/重取 × {mayReadRequirement #53/#83(confirmTail 末权限), source.version #18(最终 version 读), contextRevision #30(最终 fence 前可信 revision)} × {提交, 撤权} × {dropWake, wake-normal}=**24 例**；所有钩子均在原始只读返回之后注入。提交例最终快照必含新值（无旧 pending）；撤权例 `events` 不含任何撤权后快照（初始为空、重取仅初始快照）、`closed=[revoked]`、`active=false`、timer/deferred/listener 归零，wake 正常投递时也不会先交付 revoked 快照再 deferred 关闭。 |
| DD04 §5：丢唤醒后能追平；无可靠 push 时明确采用轮询，不虚称实时 | `wake` 仅作提示：每个观察者最多一个合并的 deferred 刷新任务 + 一个轮询 timer；唤醒风暴合并。即使 wake 存在也运行轮询安全网。若 source 无 `watch` 或 `watch` 抛错/不返回函数，`mode='polling'`，`freshness.pollIntervalMs` 明示；提交后未到 poll tick 不产生事件。丢失下一次 wake 或持续丢 wake 时，`handle.refresh()` 或下一次有界轮询追平并发出 `invalidate→snapshot`。R-101 进程内 wake 也是提示，仍保留轮询。 |
| DD04 §5、XCON-27：隐藏/未授权变化不得产生可观察通知、计数、版本、时序或错误/资源差异 | 授权投影经规范化（排序键）后计算 `vs1:<fnv64>` 内容版本；只有 `canonical(result+quality)` 变化才推进快照。隐藏记录（A 看不到的 R-102）、已授权非投影字段（`internalNote`）、其他主体授权变化可推进 durable head、触发 wake、内部 head 变化计数，但不改变 canonical；引擎不再以全局 head/wake 稳定性作为终止条件，而以连续授权投影一致性确认切点并允许 projection-neutral `neutral` 轮次，所以隐藏-only 提交不会导致 `unavailable`、额外事件、closed 或 timer/deferred 差异。新增 F2 回归：初始与重取分别对 `cut|head|revision|mayRead` × `internalNote|unauthorized R-102|other-subject grant C` 共 24 个隐藏世界，与控制世界比较规范化 events、closed、active、timers、deferred、listeners 及 cut/head/mayRead/revision 资源统计全部相等；另有 `maxCaptureAttempts=1` 隐藏高频/一次隐藏提交回归（见观察序列）。 |
| DD04 §5、J03：授权相关变化可触发失效与新快照；完整授权快照含 basis/版本/quality/coverage | 可见变化产生恰一对 `invalidate`（含前一 `basis/version`）与新的 `snapshot`，两者同步连续交付、序列单调；同一批多次提交合并成一次失效与最终一致快照。`quality.coverage` 对 `requirements.read` 为 `complete/unknown`，`unknown` 附 `coverage-unknown`；对 Context 复用授权投影的 `quality/coverage/limitations`、counts 与已授权 version。成功事件与快照深冻结。 |
| DD04 §5、J03、XCON-29：每帧/重取/交付前重验 subject/scope/destination/route、授权 revision/fence、当前许可/generation；撤权立即停止展示 | 快照 authority 绑定既有可信 `RequirementAccess`/`ContextReadPolicy`、subject 与 peer `ReadContext{scope,destination}`；每次读取、校验、终尾与最终确认都重验：generation active、`current()`（peer 绑定/生命周期）、可信 revision 非空有效、已交付行与 pending 行仍 `mayRead`（R-101 还要求 store grant 仍存在）；Context 对已交付/待交付结果的每个 node/field/edge/evidence/evidence-field 重新 `policy.mayReadResource`。已知撤权/丢失已交付或 pending 范围立即 `closeAll('revoked')`，hub 永久 fence 该句柄（同时置 `snapshotFenced`，旧句柄后续 `query` 也 `unavailable`），关闭全部旧观察者，不交付撤权后的新快照。`restartOrRevoked` 在 revision/fence 变化重取前复核旧 pending 权限；`readPending` 在读取失败时同时复核 delivered 与 pending，避免把撤销掩盖成 unavailable。F1 回归覆盖最终权限/revision/head 钩子撤权（丢 wake）Requirements/Context 初始与重取。 |
| DD04 §5、XCON-29：重授权不复活旧句柄/旧观察者/旧回调；新基线需新开 | 一旦观察到已交付范围撤权，句柄永久 fenced：旧 `observe`/`refresh` no-op 或同步 `closed{reason:'revoked'}`，旧观察者只收到一次终止且不再有任何事件，旧 `query` 也拒绝；测试覆盖合成 direct/connect、受管 `openView`/`r101View`、Context 路径，在重新授权后旧句柄仍拒绝、只有新 handle/新 incarnation 读到当前授权数据。R-101 外部 `ports.access` 撤权/重授权用显式 `refresh()` 与轮询验证。 |
| DD04 §5、J03：断线/重连/慢消费者/不匹配 → invalidate + fresh authorized snapshot；旧回调/旧代次不覆盖新基线 | `connectView` 包装层为每个连接追踪快照观察者；`disconnect()`/同 channel 新连接替换旧连接时立即取消底层订阅并 `closed{reason:'disconnected'}`，清空其 deferred、timer、wake 监听；旧 deferred 任务即便残留也被取消/代次检查丢弃。新连接 `observe` 从当前 durable 切点取得新基线和新全局单调 `incarnation`；旧观察者无事件，旧 `refresh()`/`cancel()` 不触碰新基线。测试覆盖先排队旧 wake deferred 再 disconnect/同 channel 重连，flush 后旧回调仍为空、新基线保持不变。 |
| DD04 §5、J03：取消一个观察者只释放该订阅，其他消费者与持久义务继续 | 取消为观察者局部操作：仅移除自身槽位、取消自身 deferred/poll、退订自身 wake；不设 hub fence、不影响同句柄其他观察者、其他主体观察者、旧 `query` 或 runtime。R-101 测试两观察者同 view：取消其一后另一继续收到两次真实改期快照；取消不删除 `event/journal/receipt/capture`（测试实查 SQLite 计数 2/2/2/1，`fact.current=2026-12-22`），`capture/applyEvaluation` 继续可用，`r101Perception` 的 occurrences 与持久日志保留。 |
| DD04 §5、J03：有界观察者、队列、轮询与有效期；过期/容量/异常 fail closed | `maxObservers` 默认 8（1..64），容量检查发生在解析源/读取之前，超限同步 `closed{reason:'capacity'}` 不新增唤醒或读源；取消/过期释放槽位。每观察者绝对 TTL 默认 300,000 ms（10..3,600,000），到期 tick/刷新立即 `closed{reason:'expired'}` 并释放；时钟非有限/抛错/回退按 `unavailable` fail closed。非法配置（轮询/TTL/观察者/尝试次数越界或 scheduler 形状错误）抛 `RangeError/TypeError`；源 `cut/head` 抛错、缺可信 revision、授权钩子抛错、观察者回调抛错均失败关闭且不交付未授权/不一致数据。**重试/竞争策略**：授权投影在每次 cut 都变化导致确认读预算（`3+maxCaptureAttempts` 次 cut）耗尽 → `closed{unavailable}`（持续授权竞争 fail closed）；校验/终尾/确认读预算（`MAX_VALIDATION_ROUNDS(4)+MAX_TAIL_ROUNDS(4)=8` 个确认 cut/次 capture；每次确认阶段固定 2 个 cut）耗尽、`finishTail` 循环未完成 2 次确认、或 restart 预算耗尽 → **保持 active、不产生 closed/events，按轮询 timer 在 TTL 内静默重试**，不会返回未确认 ok。隐藏-only 竞争（含交替）由确认计数正常同步捕获；交替 hidden/visible 不稳定回归（head 钩子交替隐藏 internalNote/可见改期，maxCaptureAttempts=4）断言 `events=[], closed=[], active=true, pendingTimers=1`，轮询重试仍不交付/不关闭。 |
| DD04 §3/§5、XCON-26 协调：与分页共享契约，不破坏旧查询/令牌 | 快照请求复用 `ViewRequest` 与既有授权/revision/绑定语义，但**只接受未分页完整视图**：携带 `pageSize/maxItems/filter/sort/continuation` 或位置/预算类保留字段返回 `closed{reason:'invalid-request'}`，不读源，不分页拼接、不触碰分页 token registry。旧 `query`、分页、`onClose`、`openView/connectView`、#61/#62/#49 断言全部保留；旧无快照端口视图调用 `observe` 同步 `closed{reason:'unsupported'}`，旧查询照常工作。 |
| DD04 §5：持久进度/恢复；不长期占用 DB 读事务 | 没有新增持久 consumer progress 表，也没有删除/改写旧 M2 表。订阅进度（incarnation、sequence、已交付 canonical/basis/version、deferred/poll/lease）是进程内受信内存状态；重启/断线后旧句柄失效，新 `observe` 从 durable head/当前授权重新取得 fresh snapshot。R-101 store 仅新增**加法只读** `snapshotHead()`：在一个短 `BEGIN/COMMIT` 读事务中读取既有 `delta_state.revision`、`context_state.revision`、`event max(seq)`，返回不透明 `r101:<deltaRev>:<contextRev>:<eventSeq>`；不建表、不改 grant/context/journal 写路径、不长期持有事务。已如实披露：消费进度不跨进程持久化，重连不做增量续传，只做授权 fresh resnapshot。 |
| DD04 §4、J03：workbench/浏览器既有行为回归；不接真实宿主外发 | 浏览器 harness 的 fixture fake ViewClient 仍类型兼容（`observe` 为可选方法），`renderRequirements` 旧路径未改；公共 harness 输出保持 A/B 两行。未新增依赖、未改协议 rc.2/设计/CI/根配置/锁/冻结资产；未接入网络/宿主 transport，未实现完整 Delta。 |

## 公共契约、调用入口与 DTO

### 真实入口

- `createBackendRuntime(ports).openView(subject).observe(request, observer)`：合成/注入 `ports.source` 具备可选可信快照端口时可用。
- `createBackendRuntime(ports).connectView(peer).observe(request, observer)`：同样经 peer 绑定/路由/断开生命周期包装；`disconnect()` 或同 channel 替换释放旧观察者。
- `createManagedBackendRuntime({ ports?, r101DatabasePath? }).openView/connectView(...).observe(...)`：受管包装委托底层安全视图；`r101DatabasePath` 存在时 Context 快照使用受管 R-101 store 的 durable head/进程内 wake。
- `createManagedBackendRuntime({ r101DatabasePath }).r101View(subject).observe(...)`：R-101 requirements 快照，经真实 store 授予与可选 `ports.access` 双重检查、durable head、进程内 wake。
- 所有旧 `query`/`onClose`/`openView`/`connectView` 调用保持原语义与类型；`observe` 是 `ViewClient` 的可选方法。

### 受信端口（仅测试/装配注入，客户端 DTO 不接收这些字段）

- `RequirementSource` 新增可选：`cut?(): {status:'ok'; ids; coverage; records} | {status:'unavailable'}`（一致原始切点）、`head?(): {status:'ok'; head:string|number} | {status:'unavailable'}`、`watch?(listener): unsubscribe`。旧 `listIds/find` 行为不变。受管 R-101 `buildR101Source` 内部填充三者；`runtime.r101Source(subject)` 返回值因此也带这些加法方法。`r101().snapshotHead()` 暴露只读 durable head 供诊断/验证。
- `RuntimePorts.snapshot?: ViewSnapshotConfig`：`{pollIntervalMs?, ttlMs?, maxObservers?, maxCaptureAttempts?, scheduler?}`。
- `RuntimePorts.changes?: ViewSnapshotChangeSource`：`{head(), watch?(listener)}`，供通用 `ports.context` 的 Context 快照使用；未提供时 Context observe 关闭 `unsupported`。受管 store 存在时由 store changes 优先。
- `ViewSnapshotScheduler`：`{defer(task): cancel, timer(delayMs, task): cancel}`；默认 `queueMicrotask` 与 unref 的 `setTimeout`。测试注入 `manualScheduler` 提供确定性 deferred/timer 队列和虚拟时钟，无固定睡眠。

### 公开类型（`packages/contracts/src/view.ts`）

```ts
interface ViewClient {
  query(request: ViewRequest, signal?: AbortSignal): Promise<ViewQueryResult>; // 旧
  onClose(listener: () => void): () => void;                                    // 旧
  observe?(request: ViewRequest, observer: ViewSnapshotObserver): ViewSnapshotHandle;
}
type ViewSnapshotObserver = {
  onEvent(event: ViewSnapshotEvent): void;
  onClosed?(closed: ViewSnapshotClosed): void;
};
type ViewSnapshotHandle = {
  readonly incarnation: number;
  refresh(): void; // 显式有界重取（合并/串行，不绕过授权）
  cancel(): void;  // 仅释放本订阅；之后不再回调（含不调用 onClosed）
  active(): boolean;
};
type ViewSnapshotEvent =
  | { type: 'snapshot'; sequence: number; incarnation: number; snapshot: ViewSnapshot }
  | { type: 'invalidate'; sequence: number; incarnation: number; reason: 'changed';
      previous: { basis: string; version: string } };
type ViewSnapshotClosed = {
  type: 'closed'; incarnation: number;
  reason: 'disconnected' | 'revoked' | 'expired' | 'capacity' |
          'generation-closed' | 'unavailable' | 'unsupported' | 'invalid-request' | 'error';
};
type ViewSnapshot = {
  status: 'ok';
  basis: { query: string; basis: string; version: string; incarnation: number };
  quality: { coverage: 'complete' | 'partial' | 'unknown'; limitations: ViewSnapshotLimitation[] };
  mode: 'invalidation' | 'polling';
  freshness: { pollIntervalMs: number; maxStalenessMs: number };
  result: Extract<ViewQueryResult, { status: 'ok' }>; // 完整未分页授权结果
};
```

### 状态与顺序语义

- `sequence` 按观察者从 1 递增，`invalidate` 与新 `snapshot` 各占一个序号；隐藏刷新不占序号。`incarnation`：被拒绝的 `observe`（容量/无效/拒绝）固定 `0` 且不推进计数器；被接受的观察者由进程全局单调计数器分配正数，因此不同句柄/新连接/新观察者代次不同，但同进程其他主体已接受观察会推进该数（见 F3 残余限制）。`basis` 形如 `sb1:<hash(query|version)>:<incarnation>`，`version` 形如 `vs1:<fnv64(canonical)>`，均为不透明内容标识而非 bearer 凭据；非密码学哈希只用于版本展示/比较，变化判断使用完整规范化字符串相等，避免碰撞导致漏更新。
- 初始快照在 `observe` 调用内同步完成注册→屏障→交付（成功时返回前已交付 `sequence:1`）；wake 刷新通过 `scheduler.defer` 合并异步执行；轮询 timer 由注入 scheduler 驱动；`handle.refresh()` 同步执行一次同一屏障。`observe` 参数非法、容量满、被拒绝或初始失败时同步通过 `onClosed` 告知，返回 inactive handle。
- 轮询 timer 固定从初次成功交付起按 `min(pollIntervalMs, 剩余TTL)` 重排，不因 wake/hidden 刷新改变节奏；每次成功校验即使数据不变也不发事件但会延续到租约绝对到期。到期只在观察者自身关闭，不影响同句柄其他观察者。
- `mode` 在注册时由 `authority.watch` 是否返回函数决定；`watch` 缺失/抛错/返回非函数即 `polling`。`invalidation` 模式同样有轮询 timer（丢唤醒兜底）。
- 回调抛错只关闭该观察者（`reason:'error'`），其他观察者/运行时继续。`cancel()` 自身不调用 `onClosed`；终止类关闭调用一次 `onClosed`。同步回调中取消/关闭后不会再收到下一事件（如收到 `invalidate` 后取消则不再收到 `snapshot`）。

## 竞态屏障、客户端观察序列与资源释放记录

可重复交付物：

- `tests/fixtures/view-snapshot.mjs`：`viewSnapshotFixture()` 提供 A（R-101,R-103）/B（R-102）/C 授权、隐藏字段与隐藏记录、可推进 durable `head`、可开关/计数 wake、`barrier(name, fn, {once})`（`name ∈ watch|cut|head|revision|mayRead`；钩子在底层值已读取/切点已捕获后执行，精确模拟竞态窗口）、`dropWake`/`dropNextWakes`、`listeners()`/`stats` 资源计数；`contextSnapshotFixture()` 提供授权 Context 投影、可变 `R-101-P3` 日期/源 version/head/revision/wake 与 revoke/regrant/其他主体 grant；`manualScheduler()` 提供确定性 `defer/timer/flushDeferred/advance/pendingTimers/pendingDeferred/clock`。
- `tests/integration/view-snapshot.test.mjs` 的 `recorder()` 捕获每个观察者的 `events[]` 与 `closed[]` 及 `handle.active()`/scheduler/fixture 计数，作为客户端观察序列与资源释放记录；失败时可直接重跑单用例定位增量回退。

实际预期/观察序列（全部由测试断言）：

1. 初始授权快照：`[snapshot(seq=1, version=v1, mode='invalidation', freshness=400ms, quality complete)]`；仅含 A 的 `[R-101 12-18, R-103 12-24]`，不含 R-102/隐藏字段；冻结不可写；`listeners=1, pendingTimers=1`。
2. 隐藏提交交错（R-102 改期、R-101 internalNote、给 C 授权）：wake/deferred 内部运行，但事件仍仅 1 条，`version/basis/sequence` 不变，`pendingTimers=1`；控制世界与隐藏世界规范化后的完整事件序列逐项相等。
3. 可见提交：`[snapshot(v1,s1), invalidate(s2, previous={basis b1,version v1}), snapshot(v2,s3)]`；多次连续可见提交只产生一对失效/快照（`s4/s5`）且结果包含最终状态。无 wake 的 polling 世界在 tick 前仍只有 `s1`，`advance(249)` 无事件，`advance(1)` 才得到 `invalidate(s2)+snapshot(s3)` 且 `mode:'polling'`。
4. 五个初始屏障窗口 × {正常 wake, 丢 wake} 共 10 例：均在首次交付中得到 `R-101=2026-12-30`；四个后续重取窗口例均得到 `R-101=2026-12-31`；cut/head/revision/mayRead 屏障命中后通过重新切点或校验追平，无重复交付/无泄漏旧值。
5. 丢 wake：`refresh()` 后得到 `[invalidate(s2), snapshot(s3, 12-27)]`；再丢一次 wake 时 `advance(199)` 无事件、`advance(1)` 得到 `[invalidate(s4), snapshot(s5, 12-28)]`。
6. 断线重连：旧连接序列 `[snapshot(v1), closed(disconnected)]`（仅 1 条事件，旧排队 deferred 被取消），新连接 `[snapshot(v2, 12-20)]`、新 incarnation；flush 旧任务后旧序列不变、新基线不变；同 channel 替换时旧两个观察者各收到一次 `closed(disconnected)`，新连接得到 `12-23` 且不收到旧任务。
7. 撤权/重授权：旧观察者 `[snapshot(s1), closed(revoked)]`，事件长度 1；旧 `observe` 返回 inactive 且 `closed(revoked)`、不再读源（`cutCalls` 不变）、旧 `query` 返回 `unavailable`；重新授权后旧句柄仍拒绝；新句柄得到新 `incarnation` 的 `snapshot(s1)` 且 `query` 可用。撤权插入授权复核时的旧观察者只有初始 `snapshot` 与 `closed(revoked)`，没有撤权后新快照。
8. 取消隔离：3 个观察者（同 view A 两个 + B 一个）初始 `listeners=3,pendingTimers=3`；取消第一个后 `listeners=2,pendingTimers=2,watchUnsubscribes=1`，被取消者 `events=1,closed=[]`，其余继续收到可见变化；取消全部后 `pendingTimers=0,listeners=0`。同句柄旧 `query` 在取消一个观察者后仍成功。
9. 关闭/重启：runtime.close 后所有观察者各一次 `closed(generation-closed)`，`pendingTimers=0,pendingDeferred=0,listeners=0`，旧 handle inactive；重启后旧 view 仍拒绝，新 view/新 handle 得到新快照。受管 R-101 关闭时旧观察者 `closed(generation-closed)`，新 runtime/新 r101View 用同一 durable head `r101:1:1:1` 和持久 `12-20` 重建快照。
10. 容量/过期/异常：第三观察者 `closed(capacity)` 且未新增读源/wake；取消释放槽位后可重新观察；先加入的两个观察者在虚拟时钟 `1,000,000` 起分别于 `+1000` 和 `+1400` 得到 `closed(expired)` 且 timer 归零；源/cut/head/clock/授权异常、持续 head 竞争（2 次尝试后）均无快照、`closed(unavailable)`、监听与 timer 归零；观察者回调抛错只关闭该观察者（`closed(error)`），健康观察者仍收到新快照且 `pendingTimers=1,listeners=1`。
11. 受管 R-101 真实 store：初始 `head=r101:0:1:0`、结果 `12-18 coverage unknown quality{unknown,['coverage-unknown']}`；第一次 `applyReschedule` 后 `head=r101:1:1:1`，两个观察者均 `[snapshot(s1), invalidate(s2), snapshot(s3,12-20, complete)]`；取消一个后另一观察者继续 `[invalidate(s4), snapshot(s5,12-22)]`；store `capture`/`applyEvaluation` 可用，持久表计数 `event=2,journal=2,receipt=2,capture=1`、`fact.current=2026-12-22`、occurrences 两条完整保留；Context 快照初始 `result.version=v1:...` 与 `query` 相等，`revoke('A')` 后 `head=r101:0:2:0`，requirements 与 Context 观察者均 `closed(revoked)`、旧句柄拒绝、新句柄 `closed(unavailable)`。
12. **F1 最终窗口（Requirements 新增 12 例）**：丢 wake 下，在最终 `stillAuthorized`/最终 revision/最终 head 钩子提交 `R-101→2026-12-31` → `closed=[]`、active、最终快照 `R-101=2026-12-31`（初始事件仍 1 条；重取 `snapshot(s1)→invalidate(s2)→snapshot(s3)` 且最终无旧 12-18 pending）；在相同三窗口撤 `R-101` → 初始 `events=[], closed=[revoked], active=false`；重取仅保留初始快照、`closed=[revoked]`、无撤权后新快照。干净跟踪计数：初始 8 cut / 9 head / 52 mayRead / 9 revision；重取增量 8 cut / 9 head / 82 mayRead / 9 revision（合计 16/18/134/18），测试实际断言命中最终窗口索引。
13. **F1 Context 最终窗口（新增 12 例）**：`contextSnapshotFixture` 初始干净跟踪 53 mayRead / 30 contextRevision / 9 head；重取增量 83 / 30 / 9（合计 136 / 60 / 18）。在最终权限（mayRead #52/#83）、最终 revision（#30/#30）、最终 head（#9/#9）钩子提交 `R-101-P3→2026-12-28`（丢 wake）→ 初始/重取最终结果均为 `12-28`、无旧 pending；撤权 → Requirements 同样不交付撤权后快照、`closed=[revoked]`、active=false、timers/listeners=0。`confirmTail` 还复核源 `version`：最终 head 钩子改源数据后 `version` 变化被确认，重取重新确认并交付新版本。
14. **F2 隐藏对照（初始/重取各 12 隐藏世界 + 控制）**：`cut|head|revision|mayRead` × `internalNote|R-102 unauthorized|grant/revoke C` 的隐藏世界与控制世界在初始与显式 refresh 重取中，规范化 events（含 sequence/version/quality/mode/freshness/result）、closed、active、pendingTimers、pendingDeferred、listeners 以及 cut/head/mayRead/revision 资源统计全部逐项相等；初始/重取最终公开内容分别为 `12-18`/`12-20`。独立反例：健康观察者 `maxCaptureAttempts=1`，refresh 时 cut 钩子提交一次隐藏 `internalNote` → 仍得到 `[snapshot(12-18), invalidate, snapshot(12-20)]`、active、closed=[]、pendingTimers=1、pendingDeferred=0、listeners=1、无 unavailable；初始终止性隐藏高频提交同样不被阻断。
15. **F3**：`cut.records` 混入 `null`、缺失 id、非字符串 id、空 id、隐藏 R-102 畸形字段、隐藏 R-999 畸形记录时，A 仍得到完整 `readA`/quality complete；授权 id `R-101` 记录字段畸形时得到 `R-103` 行 + `coverage:'unknown'`/`limitations:['coverage-unknown']`，不 unavailable、不终止订阅；被拒绝的容量观察者 `incarnation=0`，随后接受的新观察者 `incarnation=first+1`（拒绝不消耗代次）。
16. **第二轮 F1-a Requirements 精确确认窗口（新增 48 例）**：干净初始跟踪 9 cut / 63 mayRead / 10 revision / 13 head；重取增量 9 / 101 / 10 / 13（初始总计 9/63/10/13，重取累计 18/164/20/26）。钩子均在原始只读返回后注入：初始/重取 × {cut#8 首确认, cut#9 末确认, may#54/#86 首确认投影末钩, may#61/#97 末确认投影末钩, may#63/#101 末权限复核, head#13 最终 head} × {提交 `R-101→2026-12-31`, 撤权 `R-101`} × {丢 wake, wake 正常}。全部 48 例：提交后最终快照 `R-101=2026-12-31`（无旧 12-18/12-20 pending），`closed=[]`、active；撤权后 `events` 初始为空/重取仅 1 条初始快照、`closed=[revoked]`、inactive、`pendingTimers=0`、`pendingDeferred=0`、`listeners=0`——wake 正常投递时也没有先交付 revoked 快照再 deferred 关闭。`head#13` 提交/撤权同时覆盖“最终 fence 前可信 revision 已变化”：最后一次 trusted revision 读取返回新 revision != attempt revision，触发 restart/revoked，去掉该最终 revision 比较的变异 MA 使 4 个 dropWake 用例失败。
17. **第二轮 F1-b Context 精确确认窗口（新增 24 例）**：`contextSnapshotFixture` 干净初始/重取均 53/83 mayRead、31 revision、18 source.version、9 head；`confirmTail` 末权限 mayReadRequirement 为 #53（初始）/#83（重取），最终 `source.version` 读为 #18，最终可信 `policy.revision` 为 #31（纯读收尾）；#30 为最终 fence 前一次可信 revision。初始/重取 × {may#53/#83, ver#18, rev#30} × {提交 `phaseDate→2026-12-31/version+1/revision+1`, 撤权 A R-101} × {丢 wake, wake 正常} 共 24 例：提交后最终 Context 节点 `R-101-P3=2026-12-31` 且无旧结果；撤权后初始 `events=[]`/重取仅初始快照、`closed=[revoked]`、inactive、timers/deferred/listeners 归零，没有先展示 revoked Context 再关闭。跳过/移除 `confirmTail` 最终 revision 比较的变异 MC 使 10 个用例失败。
18. **第二轮 F1-c 交替不稳定**：`head` 钩子第奇数次隐藏修改 `internalNote`（wake:false）、第偶数次可见改期 `R-101` 在 12-30/12-31 间交替（wake:false），`maxCaptureAttempts=4`。初始 `observe` 及再 `advance(250)` 一次轮询后均 `events=[]`、`closed=[]`、active=true、`pendingTimers=1`、`pendingDeferred=0`：未收敛的 pending 永不交付、不产生 closed；`finishTail` 未达确认门槛返回 `exhausted`，refreshRecord 保持 active 静默轮询重试。

资源释放实现要点：`closeRecord` 幂等清除 deferredCancel/pollCancel/watchUnsubscribe 并触发 scheduler/fixture 对应取消；`closeAll` 对撤销/断线/generation 关闭设置永久 fence 并逐个通知；`view-sessions.bounded` 追踪连接内观察者，abort 时取消底层 handle 并通知 disconnected；R-101 store `snapshotHead()` 只用短读事务。测试结束后所有 scheduler pending timer/deferred 均为 0、fixture active listeners 为 0（runtime 尚未关闭的中途断言除外）。

## 实际验证命令与结果

环境：Windows 11 专业版 10.0.26300 / AMD64；Node `v26.15.0`；`pnpm --version` 仍为空输出（exit 0），因此全部用直接 node/vitest/tsc/nx 入口；依赖/锁/CI/根配置未改。最终代码候选 `1bd636b`（第二次整改修复实现）+ `5e570ff`（精确确认窗口回归/fixture）及恢复后的工作区实跑（报告提交仅改文档）；以下为第二轮整改后实跑结果：

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node node_modules/typescript-native/bin/tsc -p tsconfig.json` | 0 | PASS（根 TS 含新 contracts/core 源） |
| `node node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | 0 | PASS（browser TS，旧 fake ViewClient 兼容） |
| `node node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | 0 | PASS，4 项目 contracts/presentation/core/dsh-plugin |
| `node scripts/check-architecture.mjs` | 0 | PASS；`Source graph: 29 modules, 64 declared edges`；四个包/客户端 bundle 边界通过 |
| `node --test tests/architecture/*.test.mjs` | 0 | PASS 36/36 |
| `node --test tests/integration/view-snapshot.test.mjs` | 0 | PASS **134/134**（首版 33 + 首轮整改 28 + 第二轮精确窗口：F1-a 48、F1-b 24、F1-c 1 = 73；33+28+73=134） |
| `node --test tests/integration/*.test.mjs` | 0 | PASS **271/271**（原 137 全保持 + 新 134；含 #61/#62/#49/#37 view/R-101/context） |
| `node_modules/.bin/vitest.cmd run tests/foundation` | 0 | PASS，2 文件 / 18 例 |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | 0 | PASS 8/8 |
| `node --test scripts/tests/*.test.mjs` | 0 | PASS 49/49 |
| `node tests/harness/main.mjs` | 0 | PASS；`A: R-101 Release preparation · 2026-12-18`、`B: R-102 Intake review · 2026-12-21` |
| `git diff --check` | 0 | PASS（无空白错误） |

未运行（Not Run）与范围说明：

- 真实 DSH 宿主、企业适配器、真实凭据/样本、真实跨进程 push / EventSource / 网络协议、完整 Delta 连续性、性能/长时间压力基准：**NOT RUN**（不在 #64 实施范围；默认无 Delta，合成/进程内证据不冒充真实宿主可靠性）。
- Playwright 浏览器交互套件、浏览器实机渲染：**NOT RUN**（未改 presentation/browser app；root/browser tsc 与公共 harness 通过，现有 fake 兼容；由合流 CI/独立复核按需复跑）。
- 受管 `openView` 的 `r101View` context 能力未新增（旧 r101View 仍仅 requirements；Context 快照经通用 `openView`/`contextGraphFixture + changes` 与受管 store `openView` Context 覆盖）。
- 独立复核、合流、阶段/产品验收：**NOT RUN / 待协调者组织**；本报告与测试通过不等于独立 PASS。

## 变异敏感性（最终源码已恢复并重跑）

每项临时修改生产源，经 Nx 重建后仅运行 `node --test tests/integration/view-snapshot.test.mjs`；在 `finally` 中原样恢复文件并重建；恢复后每次新测试 61/61 PASS、`git diff --check` exit 0，未提交任何变异。前 5 项为首版候选 `1ed9da3` 上针对原始安全断言的变异记录（保留历史）；N1–N4 为本次整改最终源码上的实跑。

| 变异 | 位置/改动 | 结果 |
| --- | --- | --- |
| M1 关闭 wake 注册 | `domains/context/snapshot.ts`：忽略 `authority.watch(...)` 返回值/监听 | FAIL：exit 1，pass 13 / fail 20（invalidation、丢唤醒、撤权重连、R-101 等） |
| M2 跳过 head/wake 稳定性检查 | `snapshot.ts`：禁用 `headA/headB/headC` 与 `wakeCounter` 不稳定判定 | FAIL：exit 1，pass 23 / fail 10（初始/后续 cut 与授权窗口提交丢失、竞争 fail-closed 失效） |
| M3 跳过已交付范围授权复核 | `capabilities/view-snapshot.ts`：requirements `stillAuthorized` 直接返回真 | FAIL：exit 1，pass 29 / fail 4（合成/Connect/R-101 撤权/重授权） |
| M4 取消永久 fenced | `snapshot.ts`：`closeAll` 不再为 `revoked` 设置 fence/onFence | FAIL：exit 1，pass 28 / fail 5（旧句柄/观察者/Context 重授权复活） |
| M5 相同授权内容仍发事件 | `snapshot.ts`：去掉 `previous.canonical === described.canonical` 静默短路 | FAIL：exit 1，pass 24 / fail 9（隐藏变化可观察、轮询/取消/容量序列） |
| N1 去掉终尾最终确认 fence | `snapshot.ts`：跳过 Context `confirmTail` 且将最终 Fresh cut 确认替换为直接返回 pending | FAIL：exit 1，pass 56 / fail 5（Context 最终权限/最终确认窗口撤权与提交回归；恢复后 61/61） |
| N2 将隐藏中性不稳定当作致命错误 | `snapshot.ts`：`validatePending`/`finishTail` 的 `unstable` 分支改为 `failClosed('unavailable')` | FAIL：exit 1，pass 42 / fail 19（F2 隐藏对照/`maxCaptureAttempts=1` 与最终窗口回归；恢复后 61/61） |
| N3 恢复畸形隐藏记录投毒 | `capabilities/view-snapshot.ts`：缺少/非字符串/非对象 record 立即返回 unavailable | FAIL：exit 1，pass 60 / fail 1（F3 隐藏畸形 cut 记录回归；恢复后 61/61） |
| N4 被拒绝 observer 重新消耗 incarnation | `snapshot.ts`：`rejectViewSnapshot` 用 `allocateIncarnation()` 替代固定 0 | FAIL：exit 1，pass 60 / fail 1（F3 拒绝不推进代次回归；恢复后 61/61） |
| MA（第二轮）去掉最终可信 revision fence | `snapshot.ts`：`finishTail` 最终 `if (finalAuth.revision !== revision)` 改为 `false && ...` | FAIL：exit 1，pass 130 / fail 4（F1-a Requirements 初始/重取 head#13 commit/revoke dropWake；恢复后 134/134） |
| MB（第二轮）finishTail 不确认却返回未确认 ok | `snapshot.ts`：终尾 `confirmations += 1` 改为 `+= 0` 且循环结束 `return ok pending`（模拟未达确认门槛仍返回） | FAIL：exit 1，pass 122 / fail 12（F1-a head#13 各例与 F1-b ver#18 各例等；恢复后 134/134） |
| MC（第二轮）跳过 Context confirmTail 最终 revision 比较 | `capabilities/view-snapshot.ts`：`if (currentRevision !== expectedRevision)` 改为 `false && ...` | FAIL：exit 1，pass 124 / fail 10（F1-b Context may#53/#83 与 ver#18 commit 各例、旧 F1 refetch 等；恢复后 134/134） |

## 残余限制、设计取舍与回退入口

- **无可靠跨进程 push 证明**：所有 `invalidation` 仅表示进程内合成/store 通知触发的失效重取，不是实时推送保证；即使 `mode:'invalidation'` 仍保留有界轮询。R-101 的 wake 只来自受管 runtime 的进程内 store 提交通知；若通知丢失/外部写入，下一次轮询或显式 `refresh()` 追平，最坏可见性延迟为 `pollIntervalMs`。`polling` 模式下撤权停止展示同样至迟在下一次轮询/刷新生效（受 `freshness.maxStalenessMs` 约束），不宣称同步推送。
- **进程内进度而非持久 consumer progress**：订阅序号/已交付版本/租约不持久化；不实现 CTX Change Index 新表/持久 receipt/断线增量续传；重启/重连新开句柄从 durable head/当前授权 fresh resnapshot，旧句柄因 generation/撤权 fence 拒绝。R-101 durable 日志/义务不受 UI 取消影响。
- **快照只覆盖完整未分页视图**：分页查询仍走旧 `query` 令牌契约，不能把分页请求传给 `observe`（`invalid-request`）；不声称完整 Delta、字段级局部更新或跨页快照拼接。
- **快照端口要求**：通用 `requirements.read` 快照要求可信 `source.cut/head` 与 `access.contextRevision`（或 R-101 受管 store 内部提供）；通用 Context 快照还要求 `RuntimePorts.changes`。缺失时 fail closed（`unsupported`/`unavailable`），旧查询路径不受影响。`publicFixture()` 本身无快照端口，调用 `observe` 会关闭 `unsupported`；新 `viewSnapshotFixture()`/R-101 store 是公开合成入口。
- **有界与合成规模限制**：`maxObservers=8`、`maxCaptureAttempts=8`、默认 `pollIntervalMs=1000`、`ttlMs=300000` 为合成安全边界，不是性能 SLA；每次捕获的确认读预算为 `CUT_CONFIRMATIONS(3) + maxCaptureAttempts` 个 cut，校验/终尾每次 capture 总确认读预算为 `MAX_VALIDATION_ROUNDS(4)+MAX_TAIL_ROUNDS(4)=8` 个 cut；授权投影在每次 cut 都变化会耗尽确认预算并 fail closed `unavailable`（不交付未确认快照）；校验/终尾预算或 restart 预算耗尽则保持 active、静默交由轮询重试，不产生伪错误终止。隐藏-only 重复提交不消耗确认计数、不推进可观察状态。默认 scheduler 使用 unref 的 Node timer；测试用确定性手动 scheduler。回调在 `observe` 初始阶段同步执行；不承诺跨进程/多实例共享观察者。
- **设计偏差/反例**：未发现必须回退到产品/设计讨论的 L2/L3 偏差；新增 `RequirementSource` 可加快照方法和 `RuntimePorts.snapshot/changes` 为加法可信端口，未改设计文档/协议 rc.2；R-101 store 仅增加只读 `snapshotHead`，未改 M2 表语义/旧写路径。`snapshotFenced` 在观察到已交付/pending 范围撤权后也拒绝旧句柄普通 `query`，是比旧非分页 requirements 查询更严格的句柄级 fail closed，仅影响启用了快照观察的句柄；旧未观察句柄行为保持。
- **F1 第二次整改后的精确保证与残余（如实披露）**：Requirements 确认阶段每轮先 `checkPermissions → headBefore → fresh read → canonical 相等 → checkPermissions → headAfter`，清洁路径 head/wake 不稳定立即 `restartOrRevoked`；随后两轮确认结束，最后外部调用为可信 `contextRevision` 读取并必须等于本次 attempt revision。Context `confirmTail(expected, expectedRevision)` 以两轮 version/权限复核后最后读取 `policy.revision()` 并与 expectedRevision 严格比较。所有第二轮新增的确认 cut/mayRead/version 钩子回归均在原始只读返回后注入，覆盖提交/撤权、dropWake/wake 正常、Requirements/Context、初始/重取，且 `head#13`/`rev#30` 覆盖最终 fence 前可信 revision 变化。**残余边界**：① 受信只读契约前提——`mayRead/stillReadable/source.cut/source.head/source.version/contextRevision/policy.revision` 必须为纯读观察；若恶意策略在**最后一次纯读**（最终 `contextRevision`/`policy.revision`）的返回值之后才写入权限/数据，则没有任何后续检查可捕获，属于违反受信只读前提的欺骗性回调，不在纯域同步栅栏保证范围。② 对已观察到投影中性竞争（`sawInstability=true`，如隐藏提交持续触发 cut/head/mayRead 钩子）的非严格路径，确认阶段为保证 F2 隐藏世界与控制世界可观察行为/资源统计一致，允许 head 不稳定但要求连续两个 fresh read canonical 相同并最终以可信 revision 读取收尾；在此非严格路径中，如果“隐藏高频提交”与“授权可见提交在确认阶段最后一个 hook 返回值之后立即生效且丢 wake”同时发生，该次可见提交由下一个轮询/refresh 追平，而非当次同步交付；单线程无锁回调模型无法在无限隐藏写入下区分最后一条投影读取之后的隐藏/授权写入。③ 真实 R-101 store 与真实受信源不是可写回调注入点；若宿主 authority 的读取可并发提交，需要事务快照/原子 fence 才可扩展到该环境。以上残余不改变第二轮全部 134 例和既有 F2/F3 正向结果，且本报告不再声称“已覆盖最终确认窗口”为首版/第一次整改的旧表述。
- **F2/F3 残余**：Context 侧隐藏源 version 变化（若未来 Context 源允许隐藏字段更新推 version）会在 `confirmTail` 被视为 changed 并重新确认，最坏多一次内部确认/轮询，不改变公开 canonical/version/events；requirements 侧完整对照已覆盖所有钩子类型与初始/重取。Context 畸形隐藏图记录仍依赖既有 #61 `RequirementGraph` 投影的受信结构契约（本次未改 graph.ts）；F3 修复范围是 requirements `read()` 与拒绝代次。incarnation 全局已接受计数、FNV64 非密码学哈希残留如上。
- **回退入口**：若增量失败，可回退到首轮候选 `1ed9da3`（其仍含已复核 F1/F2，不建议作为验收基线）或直接回退本分支提交（`1b2e696`、`6d60be3`、`1ed9da3`、`f60c5bc`、`76ceccf`、报告提交）恢复到 `fa47b38` 基线；没有 schema 迁移、锁/依赖/根配置/设计资产变化需要撤销，没有持久订阅进度需要清理。回退后旧 query/分页/浏览器 harness 仍使用原路径；快照消费者只需不调用可选 `observe` 即回到旧 `query` 轮询/手动刷新。整改回归与竞态/释放证据由 `tests/integration/view-snapshot.test.mjs` 与 `tests/fixtures/view-snapshot.mjs` 保留，可按上表逐项复跑定位。

## 独立复核与下一步

- 首轮独立复核（独立上下文，非实施者）：绑定 base `fa47b38` / head `1ed9da3`，判 **NEEDS_REVISION**（正向：旧 query/分页/Context/R101 回归、类型/架构/取消隔离/重连/撤权重授旧句柄、普通单次隐藏变化静默均通过；CI windows 已 SUCCESS；F1/F2/F3）。该结论保留，不改为 PASS。
- 第二轮独立复核（独立上下文，非实施者）：绑定 base `fa47b38` / head `87f9240`，确认 **F2、F3 已修复、正向 L1/L2/L3 全 PASS**，但判 **仍 NEEDS_REVISION**，仅剩 F1（High，F1-a/b/c：新最终确认读取内部同类漏栅栏、`confirmTail` 最终 mayRead/version 读无 revision 复检、`finishTail` 未确认返回 ok）。该结论保留，不改为 PASS。
- 本次（第二次且最终整改）独立复验：待协调者 `lead` 另行组织**未参与本实施**的新上下文；链接待其登记，当前 **Unknown / pending**。本报告不预签 PASS、审阅结论、合并批准或验收；PR #89 保持 Draft，不合流、不标 ready。
- 下一动作：协调者核对本报告与第二次整改候选 PR head、组织独立复验；如发现新反例，按原任务回退/修复后再复核；合流与 main 由协调者按有效委托执行。
- 私有计量/宿主会话标识/企业环境：**Unknown**（本次仅公开合成环境，不使用任何企业私有数据/凭据）。
