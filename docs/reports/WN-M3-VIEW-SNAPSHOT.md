# WorkNerve #64 · M3 授权视图快照、失效重取与取消生命周期 · 交付与验证报告

## 任务、授权、基准与候选状态

- 任务：`WN-M3-VIEW-SNAPSHOT` / [#64](https://github.com/LordVenatagon/dsh-worknerve/issues/64)，父目标 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2)；已登记 intake：[issue #64 comment 7721274742](https://github.com/LordVenatagon/dsh-worknerve/issues/64#issuecomment-7721274742)。
- 授权：[常设授权 WN-STAGE-CONTINUE-20261215-r1](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7719924098) 已启动 M3，按 GOV-001 §3.1 / PR #87 连续交付规则与 AGENT-ENGINEERING §8.2 接续；M2 #49 阶段验收通过为前置。真实企业/凭据、封存 #10/PR21、真实宿主外发、发布/部署、完整 Delta、阶段/产品验收不在范围。
- 执行身份：DSH 工程入口协调者 `lead` 委派的独立实施会话 `view-snapshot-implementer`；尝试 `m3-view-snapshot-01`；单一实施写入线；分支 `codex/m3-view-snapshot`；工作区 `D:\itemPerson\dsh-worknerve`。
- 起始基准：`main` = `fa47b389a16b724c8354d3b4765b01071db5eecc`（#61 PR #86、#62 PR #88 合流后，工作区 clean）；开工与实际验证时 SGT 2026-12-15 10:34–10:46 均在 02:00–20:00 执行窗口内。
- 候选提交：实现 `1b2e69637a0c025db73253fc776624884f602b61`；测试/fixture `6d60be3014104db7ae0fee7e4c0509e3ef46a845`；本交付报告提交位于其后。**最终候选 head = 包含本报告的 `codex/m3-view-snapshot` 提交**，精确 SHA 以交付回执与草稿 PR head 为准（未合入 main）。
- 状态：`review-ready`（仅实施方自测与证据交付；**独立复核待未参与实施的新上下文执行，本报告不签发 PASS、M3 阶段验收或产品验收**）。

## 原目标与本次交付

现有 `ViewClient` 只有 `query(request, signal?)` 与 `onClose(listener)`。本次在不改变旧查询、分页、关闭通知和 `openView`/`connectView` 语义的前提下，为真实 facade 增加**可选、加法**的快照观察生命周期：

`authorize → register wake (or polling) → consistent cut read → recheck head/fence → deliver authorized snapshot → invalidate + fresh authorized snapshot (or terminal closed) → cancel/disconnect/revoke/expire releases only that subscription`

- 默认**不启用 Delta**：只交付 `invalidation` 或显式 `polling` 下的完整授权快照；不发送 raw journal、部分 mutation 或伪造的宿主 EventSource。没有证明可靠跨进程 push 前，即使存在进程内 wake，也始终保留有界轮询作为丢唤醒安全网，并在 `freshness` 中明示 `pollIntervalMs/maxStalenessMs`。
- 每个快照带不可变 `basis`（`query`、`basis`、`version`、`incarnation`）、`quality{coverage,limitations}`、`mode`、`freshness` 和**完整**授权 `result`（未分页的 `requirements.read` 或 `requirements.context.read`）。公开 `version/basis` 只由授权投影与质量内容决定，隐藏或未授权变化不会改变版本、序号、计数或轮询节奏。
- 取消/断线/撤权/过期/容量/异常均 fail closed，并释放该观察者的 wake 监听、延时刷新任务、轮询 timer 和观察者槽位；R-101 持久表在 UI 取消后保持完整，未新增表、未改旧写路径。

## 设计对应（DD04 §5 / J03 / XCON-27 / XCON-29 / J04 M3）

| 原文要求 | 本次实现与证据 |
| --- | --- |
| DD04 §5、STRUCTURE J03、XCON-27：先注册 wake 再读一致切点，复核 durable head/fence，注册窗口提交不丢 | 观察者先登记到 hub、再注册 wake（`watch`/进程内 store wake，或在无 wake 时明确 polling），然后按 `authStart → headStart → cut read → 校验循环` 读取。校验循环在 cut 前后、授权钩子和已交付范围复核之后继续读取 head 与可信授权 revision；任何 head 变化、wake 计数变化或 revision 变化都判定该次尝试不稳定并重新读取；最多 `maxCaptureAttempts` 次仍有竞态则 fail closed `unavailable`。`tests/integration/view-snapshot.test.mjs` 对初始快照在 **watch 注册、一致 cut、head 复核、授权 revision 复核、授权 mayRead 复核** 五个窗口分别插入提交，且分别在有 wake 与丢 wake 两种模式下断言初始快照包含更新；对后续重取在 cut/head/revision/mayRead 窗口插入提交亦断言追平。 |
| DD04 §5：丢唤醒后能追平；无可靠 push 时明确采用轮询，不虚称实时 | `wake` 仅作提示：每个观察者最多一个合并的 deferred 刷新任务 + 一个轮询 timer；唤醒风暴合并。即使 wake 存在也运行轮询安全网。若 source 无 `watch` 或 `watch` 抛错/不返回函数，`mode='polling'`，`freshness.pollIntervalMs` 明示；提交后未到 poll tick 不产生事件。丢失下一次 wake 或持续丢 wake 时，`handle.refresh()` 或下一次有界轮询追平并发出 `invalidate→snapshot`。R-101 进程内 wake 也是提示，仍保留轮询。 |
| DD04 §5、XCON-27：隐藏/未授权变化不得产生可观察通知、计数、版本或时序差异 | 授权投影经规范化（排序键）后计算 `vs1:<fnv64>` 内容版本；只有 `canonical(result+quality)` 变化才推进快照。隐藏记录（如 A 看不到的 R-102）、已授权记录的非投影字段（`internalNote`）、其他主体授权变化即便推进 durable head、触发 wake 与内部刷新，也不发事件、不递增 `sequence`、不改 `version/basis`、不改变轮询 timer 数。测试含单观察者静默断言，以及“控制世界 vs 隐藏提交交错世界”完整客户端事件序列逐项相等断言。 |
| DD04 §5、J03：授权相关变化可触发失效与新快照；完整授权快照含 basis/版本/quality/coverage | 可见变化产生恰一对 `invalidate`（含前一 `basis/version`）与新的 `snapshot`，两者同步连续交付、序列单调；同一批多次提交合并成一次失效与最终一致快照。`quality.coverage` 对 `requirements.read` 为 `complete/unknown`，`unknown` 附 `coverage-unknown`；对 Context 复用授权投影的 `quality/coverage/limitations`、counts 与已授权 version。成功事件与快照深冻结。 |
| DD04 §5、J03、XCON-29：每帧/重取/交付前重验 subject/scope/destination/route、授权 revision/fence、当前许可/generation；撤权立即停止展示 | 快照 authority 绑定既有可信 `RequirementAccess`/`ContextReadPolicy`、subject 与 peer `ReadContext{scope,destination}`；每次读取、校验和交付前重验：generation active、`current()`（peer 绑定/生命周期）、可信 revision 非空有效、已交付行仍 `mayRead`（R-101 还要求 store grant 仍存在）；Context 对已交付的每个 node/field/edge/evidence/evidence-field 重新 `policy.mayReadResource`。已知撤权/丢失已交付范围立即 `closeAll('revoked')`，hub 永久 fence 该句柄（同时置 `snapshotFenced`，旧句柄后续 `query` 也 `unavailable`），关闭全部旧观察者，不交付撤权后的新快照；授权钩子内（cut 读/head/授权复核/stillAuthorized 期间）触发的撤权会被最终 fence 丢弃。 |
| DD04 §5、XCON-29：重授权不复活旧句柄/旧观察者/旧回调；新基线需新开 | 一旦观察到已交付范围撤权，句柄永久 fenced：旧 `observe`/`refresh` no-op 或同步 `closed{reason:'revoked'}`，旧观察者只收到一次终止且不再有任何事件，旧 `query` 也拒绝；测试覆盖合成 direct/connect、受管 `openView`/`r101View`、Context 路径，在重新授权后旧句柄仍拒绝、只有新 handle/新 incarnation 读到当前授权数据。R-101 外部 `ports.access` 撤权/重授权用显式 `refresh()` 与轮询验证。 |
| DD04 §5、J03：断线/重连/慢消费者/不匹配 → invalidate + fresh authorized snapshot；旧回调/旧代次不覆盖新基线 | `connectView` 包装层为每个连接追踪快照观察者；`disconnect()`/同 channel 新连接替换旧连接时立即取消底层订阅并 `closed{reason:'disconnected'}`，清空其 deferred、timer、wake 监听；旧 deferred 任务即便残留也被取消/代次检查丢弃。新连接 `observe` 从当前 durable 切点取得新基线和新全局单调 `incarnation`；旧观察者无事件，旧 `refresh()`/`cancel()` 不触碰新基线。测试覆盖先排队旧 wake deferred 再 disconnect/同 channel 重连，flush 后旧回调仍为空、新基线保持不变。 |
| DD04 §5、J03：取消一个观察者只释放该订阅，其他消费者与持久义务继续 | 取消为观察者局部操作：仅移除自身槽位、取消自身 deferred/poll、退订自身 wake；不设 hub fence、不影响同句柄其他观察者、其他主体观察者、旧 `query` 或 runtime。R-101 测试两观察者同 view：取消其一后另一继续收到两次真实改期快照；取消不删除 `event/journal/receipt/capture`（测试实查 SQLite 计数 2/2/2/1，`fact.current=2026-12-22`），`capture/applyEvaluation` 继续可用，`r101Perception` 的 occurrences 与持久日志保留。 |
| DD04 §5、J03：有界观察者、队列、轮询与有效期；过期/容量/异常 fail closed | `maxObservers` 默认 8（1..64），容量检查发生在解析源/读取之前，超限同步 `closed{reason:'capacity'}` 不新增唤醒或读源；取消/过期释放槽位。每观察者绝对 TTL 默认 300,000 ms（10..3,600,000），到期 tick/刷新立即 `closed{reason:'expired'}` 并释放；时钟非有限/抛错/回退按 `unavailable` fail closed。非法配置（轮询/TTL/观察者/尝试次数越界或 scheduler 形状错误）抛 `RangeError/TypeError`；源 `cut/head` 抛错、缺可信 revision、授权钩子抛错、观察者回调抛错、持续 head 竞争耗尽尝试次数均失败关闭且不交付未授权/不一致数据。 |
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

- `sequence` 按观察者从 1 递增，`invalidate` 与新 `snapshot` 各占一个序号；隐藏刷新不占序号。`incarnation` 进程内单调全局分配，每次 `observe`（包括被拒绝/新连接/新句柄）全新；旧代次不会与任何新句柄同号。`basis` 形如 `sb1:<hash(query|version)>:<incarnation>`，`version` 形如 `vs1:<fnv64(canonical)>`，均为不透明内容标识而非 bearer 凭据；非密码学哈希只用于版本展示/比较，变化判断使用完整规范化字符串相等，避免碰撞导致漏更新。
- 初始快照在 `observe` 调用内同步完成注册→屏障→交付（成功时返回前已交付 `sequence:1`）；wake 刷新通过 `scheduler.defer` 合并异步执行；轮询 timer 由注入 scheduler 驱动；`handle.refresh()` 同步执行一次同一屏障。`observe` 参数非法、容量满、被拒绝或初始失败时同步通过 `onClosed` 告知，返回 inactive handle。
- 轮询 timer 固定从初次成功交付起按 `min(pollIntervalMs, 剩余TTL)` 重排，不因 wake/hidden 刷新改变节奏；每次成功校验即使数据不变也不发事件但会延续到租约绝对到期。到期只在观察者自身关闭，不影响同句柄其他观察者。
- `mode` 在注册时由 `authority.watch` 是否返回函数决定；`watch` 缺失/抛错/返回非函数即 `polling`。`invalidation` 模式同样有轮询 timer（丢唤醒兜底）。
- 回调抛错只关闭该观察者（`reason:'error'`），其他观察者/运行时继续。`cancel()` 自身不调用 `onClosed`；终止类关闭调用一次 `onClosed`。同步回调中取消/关闭后不会再收到下一事件（如收到 `invalidate` 后取消则不再收到 `snapshot`）。

## 竞态屏障、客户端观察序列与资源释放记录

可重复交付物：

- `tests/fixtures/view-snapshot.mjs`：`viewSnapshotFixture()` 提供 A（R-101,R-103）/B（R-102）/C 授权、隐藏字段与隐藏记录、可推进 durable `head`、可开关/计数 wake、`barrier(name, fn, {once})`（`name ∈ watch|cut|head|revision|mayRead`；钩子在底层值已读取/切点已捕获后执行，精确模拟竞态窗口）、`dropWake`/`dropNextWakes`、`listeners()`/`stats` 资源计数；`manualScheduler()` 提供确定性 `defer/timer/flushDeferred/advance/pendingTimers/pendingDeferred/clock`。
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

资源释放实现要点：`closeRecord` 幂等清除 deferredCancel/pollCancel/watchUnsubscribe 并触发 scheduler/fixture 对应取消；`closeAll` 对撤销/断线/generation 关闭设置永久 fence 并逐个通知；`view-sessions.bounded` 追踪连接内观察者，abort 时取消底层 handle 并通知 disconnected；R-101 store `snapshotHead()` 只用短读事务。测试结束后所有 scheduler pending timer/deferred 均为 0、fixture active listeners 为 0（runtime 尚未关闭的中途断言除外）。

## 实际验证命令与结果

环境：Windows 11 专业版 10.0.26300 / AMD64；Node `v26.15.0`；`pnpm --version` 仍为空输出（exit 0），因此全部用直接 node/vitest/tsc/nx 入口；依赖/锁/CI/根配置未改。最终代码候选 `1b2e696` + `6d60be3` 及恢复后的工作区实跑（报告提交仅改文档）：

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node node_modules/typescript-native/bin/tsc -p tsconfig.json` | 0 | PASS（根 TS 含新 contracts/core 源） |
| `node node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | 0 | PASS（browser TS，旧 fake ViewClient 兼容） |
| `node node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | 0 | PASS，4 项目 contracts/presentation/core/dsh-plugin |
| `node scripts/check-architecture.mjs` | 0 | PASS；`Source graph: 29 modules, 64 declared edges`；四个包/客户端 bundle 边界通过 |
| `node --test tests/architecture/*.test.mjs` | 0 | PASS 36/36 |
| `node --test tests/integration/view-snapshot.test.mjs` | 0 | PASS 33/33（新增） |
| `node --test tests/integration/*.test.mjs` | 0 | PASS 170/170（原 137 全保持 + 新 33；含 #61/#62/#49/#37 view/R-101/context） |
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

每项临时修改生产源，经 Nx 重建后仅运行 `node --test tests/integration/view-snapshot.test.mjs`；在 `finally` 中原样恢复文件并重建；恢复后每次新测试 33/33 PASS、`git diff --check` exit 0，未提交任何变异。

| 变异 | 位置/改动 | 结果 |
| --- | --- | --- |
| M1 关闭 wake 注册 | `domains/context/snapshot.ts`：忽略 `authority.watch(...)` 返回值/监听 | FAIL：exit 1，pass 13 / fail 20（invalidation、丢唤醒、撤权重连、R-101 等） |
| M2 跳过 head/wake 稳定性检查 | `snapshot.ts`：禁用 `headA/headB/headC` 与 `wakeCounter` 不稳定判定 | FAIL：exit 1，pass 23 / fail 10（初始/后续 cut 与授权窗口提交丢失、竞争 fail-closed 失效） |
| M3 跳过已交付范围授权复核 | `capabilities/view-snapshot.ts`：requirements `stillAuthorized` 直接返回真 | FAIL：exit 1，pass 29 / fail 4（合成/Connect/R-101 撤权/重授权） |
| M4 取消永久 fenced | `snapshot.ts`：`closeAll` 不再为 `revoked` 设置 fence/onFence | FAIL：exit 1，pass 28 / fail 5（旧句柄/观察者/Context 重授权复活） |
| M5 相同授权内容仍发事件 | `snapshot.ts`：去掉 `previous.canonical === described.canonical` 静默短路 | FAIL：exit 1，pass 24 / fail 9（隐藏变化可观察、轮询/取消/容量序列） |

## 残余限制、设计取舍与回退入口

- **无可靠跨进程 push 证明**：所有 `invalidation` 仅表示进程内合成/store 通知触发的失效重取，不是实时推送保证；即使 `mode:'invalidation'` 仍保留有界轮询。R-101 的 wake 只来自受管 runtime 的进程内 store 提交通知；若通知丢失/外部写入，下一次轮询或显式 `refresh()` 追平，最坏可见性延迟为 `pollIntervalMs`。`polling` 模式下撤权停止展示同样至迟在下一次轮询/刷新生效（受 `freshness.maxStalenessMs` 约束），不宣称同步推送。
- **进程内进度而非持久 consumer progress**：订阅序号/已交付版本/租约不持久化；不实现 CTX Change Index 新表/持久 receipt/断线增量续传；重启/重连新开句柄从 durable head/当前授权 fresh resnapshot，旧句柄因 generation/撤权 fence 拒绝。R-101 durable 日志/义务不受 UI 取消影响。
- **快照只覆盖完整未分页视图**：分页查询仍走旧 `query` 令牌契约，不能把分页请求传给 `observe`（`invalid-request`）；不声称完整 Delta、字段级局部更新或跨页快照拼接。
- **快照端口要求**：通用 `requirements.read` 快照要求可信 `source.cut/head` 与 `access.contextRevision`（或 R-101 受管 store 内部提供）；通用 Context 快照还要求 `RuntimePorts.changes`。缺失时 fail closed（`unsupported`/`unavailable`），旧查询路径不受影响。`publicFixture()` 本身无快照端口，调用 `observe` 会关闭 `unsupported`；新 `viewSnapshotFixture()`/R-101 store 是公开合成入口。
- **有界与合成规模限制**：`maxObservers=8`、`maxCaptureAttempts=8`、默认 `pollIntervalMs=1000`、`ttlMs=300000` 为合成安全边界，不是性能 SLA；持续高竞争会导致 fail closed `unavailable` 而非交付不一致快照。默认 scheduler 使用 unref 的 Node timer；测试用确定性手动 scheduler。回调在 `observe` 初始阶段同步执行；不承诺跨进程/多实例共享观察者。
- **设计偏差/反例**：未发现必须回退到产品/设计讨论的 L2/L3 偏差；新增 `RequirementSource` 可加快照方法和 `RuntimePorts.snapshot/changes` 为加法可信端口，未改设计文档/协议 rc.2；R-101 store 仅增加只读 `snapshotHead`，未改 M2 表语义/旧写路径。`snapshotFenced` 在观察到已交付范围撤权后也拒绝旧句柄普通 `query`，是比旧非分页 requirements 查询更严格的句柄级 fail closed，仅影响启用了快照观察的句柄；旧未观察句柄行为保持。Context/合成路径已覆盖，真实企业字段级权限/宿主交付仍待后续任务独立验证。
- **回退入口**：若增量失败，回退本分支提交（实现 `1b2e696`、测试 `6d60be3`、报告提交）即可恢复到 `fa47b38` 基线；没有 schema 迁移、锁/依赖/根配置/设计资产变化需要撤销，没有持久订阅进度需要清理。回退后旧 query/分页/浏览器 harness 仍使用原路径；快照消费者只需不调用可选 `observe` 即回到旧 `query` 轮询/手动刷新。竞态/释放证据由 `tests/integration/view-snapshot.test.mjs` 与 `tests/fixtures/view-snapshot.mjs` 保留，可按上表逐项复跑定位。

## 独立复核与下一步

- 独立复核人/上下文：待协调者 `lead` 另行组织**未参与本实施**的新上下文；链接待其登记，当前 **Unknown / pending**。本报告不预签 PASS、审阅结论、合并批准或验收。
- 下一动作：协调者核对本报告与候选 PR head、组织独立反证/复核；如发现竞态或泄漏反例，按原任务回退/修复后再复核；合流与 main 由协调者按有效委托执行。
- 私有计量/宿主会话标识/企业环境：**Unknown**（本次仅公开合成环境，不使用任何企业私有数据/凭据）。
