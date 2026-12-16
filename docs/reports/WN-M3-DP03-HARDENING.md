# WorkNerve #71 后续硬化 · O1 撤空降级 + recovery-marked 库防 legacy 绕过 + 最小合成故障矩阵 · 实施与验证报告

> 结论先行：本有界硬化 slice 在 `main 82fbc3b`（PR #100 已合入的 recovery-aware runtime + owner 提醒禁用）之上关闭三组残余：**O1**（最后一个重确认为撤权撤空时持久降级 blocked，不留 `fresh-baseline-only + reconfirmations=[]` 窗口）；**recovery-marked 库防 legacy opt-out 绕过**（任一持久 recovery 标记使 legacy `start()` 返回 `unavailable`、不暴露 R-101/REQ-050/view facade、不清标记；未启用 recovery 的普通 legacy 库保持原行为）；**最小合成故障/异常矩阵**（子进程强杀、WAL/SHM/恢复副本损坏、状态/schema 损坏、SQLite BUSY 锁、两个 recovery-aware 实例先后操作）全部用真实 OS 临时 SQLite/WAL 实跑。**仍未证明抗回滚、无可信独立锚点、不自动检测恢复、不是生产恢复方案、不操作真实企业/外网/宿主；从未启用 recovery 的无标记 legacy 旧副本仍无法自动识别；direct owner 内部 API 绕过不在运行时拦截范围；DP-03 Architecture Risk 保留，不宣称 #71 全量通过或 DP-03 完成，不签 PASS。**

## 任务、授权、基准与状态

- 任务：`WN-M3-DP03-RESTORE` / [#71](https://github.com/LordVenatagon/dsh-worknerve/issues/71) 的有界硬化 slice（PR #100 复核 PASS 后保留 O1 Low 与 remaining-scope-analyst 最高优先建议：recovery 兼容/反绕过 + 最小合成故障矩阵）。依据：维护者 D1=选项 A（#2 comment `7733292129`）保守 fail-closed 合成恢复门禁；不建独立可信锚点/不改信任架构/不证明抗回滚/不提供真正生产恢复方案/不操作实际数据/真实企业/外网/发布；DP-03 Architecture Risk 保留；维护者“没有完成的点正常推进 彻底完成并验证完了就合并到 main”。
- 执行身份：协调者 `lead` 委派的单一实施写入者 `restore-gate-implementer`；未派生 Agent/子 Agent，未 push/改 GitHub、未动其他工作区/分支，仅本地提交。
- 隔离工作区：`D:\itemPerson\dsh-worknerve-wt\m3-dp03-hardening2`；分支 `codex/m3-dp03-hardening2`；base `main = 82fbc3b85bee3e6244c4a033d8ce55d366005f9f`（PR #100 已合入，工作区 clean）。
- 分步提交：
  - `8ffa618cdab68896cc1ca524705fa2622cb8ac07` — `fix(m3): harden recovery downgrade, marked-legacy bypass and fault fence (#71)`：O1 降级、legacy 标记检测、owner 标记/锁预检、runtime DB-backed epoch/superseded 检查、14 例集成测试、README。
  - `20c439e` — `fix(m3): fence superseded perception reads and refused legacy state (#71 F3/O2)`：F3/O2 整改实现、第 15 例回归。
  - 第二轮复核 PASS 后非阻断静态观察 O3 收尾提交（`fix(m3): clear stale legacy refusal on successful retry (#71 O3)`）：成功 legacy start 清理 `legacyUnavailableReason`、第 16 例 O3 回归、README/报告更新；最终 HEAD 见交付回执。
  - 本报告文档提交（最终 HEAD 见交付回执）。
- 状态：第二轮独立复核 **PASS**（仅本硬化/故障矩阵切片，由复核者/lead 记录；实施者不签发 PASS）；非阻断静态观察 O3 已顺手收尾，候选等待 lead 确认。仍不宣称 #71 全量或 DP-03 完成。

## 第一轮独立复核整改（F3 High + O2 Low）

- **F3 [High/Blocker，已整改] superseded 实例仍可通过 `r101Perception` / `req050Perception` 读取新 fresh 数据**：
  - 根因：`recoverySubjectAllowed()` / `recoveryScopeAllowed()` 只检查内存 `recoveryState`；两 perception 入口只调 `recoveryScopeAllowed` 后直接读 store，未经过 DB-backed `recoveryFresh()/recoveryFacadeAlive()/recoverySuperseded()`。
  - 整改（`composition/index.ts`）：`recoverySubjectAllowed()` 与 `recoveryScopeAllowed()` 自身先要求 DB-backed `recoveryFresh()`（内存 state 与 SQLite `recovery_state` status/incarnation 一致、均 fresh 且 `reconfirmations.length>0` 才通过），无递归（`recoveryFresh()` 只读内存/persisted state，不调用 subject/scope 谓词）；`r101Perception(subject)` 在调用 store 前判定 `recoveryRequested && (!recoveryFresh() || !recoveryScopeAllowed(subject,'R-101'))` 即返回 `deriveR101Perception({status:'unavailable'})`；`req050Perception(subject)` 同样加 `!recoveryFresh()` + scope 检查并返回 `{status:'unavailable'}`。
  - 回归（新增第 15 例 `DP-03 F3 regression`，真实临时 SQLite/WAL）：实例1 blocked inc1→admit FULL fresh inc2；验证 fresh 正常路径 `r101Perception('A')` 返回完整投影（original `2026-12-18`, next `2026-12-20`, changed true, coverage complete, occurrences 存在），`req050Perception('A'/'T')` 返回完整 `requirementId REQ-050/plannedDate/version/deployment.outcome failed`。实例2 start 持久 blocked inc3 后实例1 state unavailable/superseded，两 perception 均 `{status:'unavailable'}`；实例2 显式 admit FULL fresh inc4 后实例1 `r101Perception('A')`、`req050Perception('A')`、`req050Perception('T')` 全部 `deepEqual {status:'unavailable'}` 且逐一断言不含 `original/next/changed/occurrences/coverage/requirementId/plannedDate/version/deployment/quality/rescheduled` 等数据字段；实例1 snapshotHead/read/checkpoint/openView/r101Source/r101View/admit 仍 unavailable/拒绝。实例2 新 fresh perception 正常返回 A/T 数据，未重确认 B 两 perception 均 unavailable；新 blocked runtime perception 均 `{status:'unavailable'}`。普通未标记 legacy 库 `fx.seedSeenSlice` 后 `r101Perception('A')` 返回 next `2026-12-20`/original `2026-12-18`，`req050Perception('A')` 返回 REQ-050/plannedDate/state legacy/realtime true，证明 blocked/fresh/legacy 正常路径不误伤。旧 14 例全部保持通过。
  - 变异：`M-F3-SCOPE-AND-PERCEPTION-MEMORY-ONLY`（同时去掉 subject/scope 的 DB-backed `recoveryFresh()` 守卫与两 perception 的显式 `!recoveryFresh()` 守卫，回到旧内存-only 路径）→ 新集成测试 **exit 1**，F3 回归失败；未缓存直建并恢复原文重建。
- **O2 [Low，已整改] legacy 因 marked 库被拒时 `recovery().state()` 仍称 legacy/live**：
  - 整改：新增 `legacyUnavailableReason`；legacy start 因持久 recovery 标记拒绝设 `'recovery-marked-requires-recovery-mode'`；legacy 获取阶段其他失败设 `'legacy-runtime-unavailable'`。refused 时 `recovery().state()` 返回冻结 `{enabled:false, status:'unavailable', admission:'closed', delivery:'closed', realtime:false, recoveryClaim:'unverified', reason:<上述>}`；正常未标记 legacy start 仍返回 `{enabled:false,status:'legacy',delivery:'legacy',realtime:true}`。
  - 回归：`assertLegacyRefusesMarked` 对 blocked/fresh marked、单标记变体、损坏状态矩阵等每次被拒 legacy 断言 refused state 形状与 reason；malformed-recovery-state-schema 因 owner 打开失败断言 reason `legacy-runtime-unavailable`；普通 legacy 测试继续断言 `status:'legacy'/realtime:true`。
  - 变异：`M-O2-REFUSED-LEGACY-STATE-NOT-RECORDED`（不记录 refused reason）→ 新集成测试 **exit 1**（`blocked-marked: refused legacy state must not claim live legacy delivery`）。
- **O3 [Low，非阻断静态观察，已整改] 同一 legacy runtime 瞬态失败后重试成功仍残留 refused state**：
  - 根因：`legacyUnavailableReason` 只在拒绝/失败时设置，成功 `start()` 未清理；若一次 legacy 获取因瞬态原因失败（state 报 `legacy-runtime-unavailable`/closed），随后同 runtime 重试成功实际已进入工作 legacy，state 仍报 unavailable/closed/refused。
  - 整改（`composition/index.ts`）：成功 start 设置 `current=acquired` 前清空 `legacyUnavailableReason = undefined`。普通首次成功 legacy 仍 `legacy/realtime true`；marked 拒绝态与重复拒绝不变；recovery-aware 成功清理无副作用（该字段仅 legacy 使用）。
  - 回归（新增第 16 例 `DP-03 O3 regression`，真实临时 SQLite/WAL 无测试钩子）：外部连接 `BEGIN IMMEDIATE` 锁住 R-101 临时普通 legacy 库使同一 runtime 首次 `start()` 因 `SQLITE_BUSY` 瞬态失败 → 返回 `unavailable`，`recovery().state()` 为 `{enabled:false,status:'unavailable',admission:'closed',delivery:'closed',realtime:false,recoveryClaim:'unverified',reason:'legacy-runtime-unavailable'}`，`r101()/req050()===undefined`、openView unavailable、`admit({})` 为 recovery-not-enabled；释放外部锁后**同一 runtime** `start()` 成功 → `recovery().state()` 精确回到 `{enabled:false,status:'legacy',delivery:'legacy',realtime:true}`；随后 `fx.seedSeenSlice`、A observations `ok`、`r101().snapshotHead() ok`、A risk candidates 1 条 `pending` 均正常，state 保持 legacy/realtime true；marked 拒绝与普通首次成功行为由旧例继续覆盖。
  - 变异：`M-O3-STALE-REFUSAL-NOT-CLEARED`（删去成功 start 的 `legacyUnavailableReason = undefined`）→ 新集成测试 **exit 1**，O3 回归在第 1917 行 `deepEqual` 捕获（重试成功后 state 仍 unavailable）；未缓存直建并恢复原文重建。
- **文档/计数**：本硬化 slice 实际共 **7 文件** = 5 生产/测试/README（`composition/index.ts`, `r101-store.ts`, `req050-store.ts`, `worknerve/README.md`, `dp03-runtime-recovery.test.mjs`）+ 2 报告（本报告新增、`WN-M3-DP03-RUNTIME.md` 顶部链接）；F3/O2/O3 整改修改 `composition/index.ts`、测试、README 与本报告。README/报告 supersede 段现明确包含 `r101Perception`/`req050Perception` 两入口与 legacy retry 清理语义，不再 overclaim。

## 变更文件（本轮共 7 文件：5 生产/测试/README + 2 报告）

1. `packages/worknerve/src/infrastructure/r101-store.ts`：
   - 新增 `downgradeRecoveryRow` 与 `hasRecoveryMarker()`、`probeRecoveryWriteLock()`。
   - `withdrawRecoveryScope(subject, scope)`：当 `remaining.length === 0` 时在同一事务内把 `recovery_state` 持久降级为 `status='blocked', continuity='unknown', reconfirmations_json='[]', delivery='closed'`，并把 `gate_json` 改为 blocked/admission closed/delivery closed/reasons `all-reconfirmations-withdrawn`；不再写 `fresh-baseline-only + []`。返回降级后的 state 供 runtime 同步升级 incarnation 并 fence REQ-050 owner。
   - `hasRecoveryMarker()` 检测 R-101 `recovery_state` 任意行（含损坏行）；打不开/查询异常 fail closed 返回 true。
   - `probeRecoveryWriteLock()` 用 `BEGIN IMMEDIATE; ROLLBACK` 只探测 R-101 写锁（不写数据），失败返回 false。
2. `packages/worknerve/src/composition/index.ts`（含 F3/O2 整改）：
   - `recoveryFresh()` / `recoveryFacadeAlive()` 现在同时要求：内存 state 与 SQLite 持久 `recovery_state` 的 status/incarnation 一致、均为 `fresh-baseline-only` 且 `reconfirmations.length > 0`；被另一实例改写持久状态时第一实例的旧 facade 自动失效。
   - **F3 整改**：`recoverySubjectAllowed()` / `recoveryScopeAllowed()` 先要求 DB-backed `recoveryFresh()`；`r101Perception` / `req050Perception` 在调用 store 前显式要求 `recoveryFresh()` + `recoveryScopeAllowed`，被 supersede/blocked 时只返回 unavailable 形状。
   - **O2 整改**：legacy 被拒或获取失败时记录 `legacyUnavailableReason`，`recovery().state()` 返回 unavailable/admission closed/delivery closed/realtime false 及 reason，不再宣称 legacy live。
   - `recoverySuperseded()` + `recoverySummary()/admit()`：内存 state 与持久状态被外部/另一实例取代时，`state()` 返回 `status:'unavailable', reason:'recovery-state-superseded', admission closed/delivery closed`，`admit()` 返回 `unavailable`，不写出半套新状态。
   - `commitRecovery()`：在 touching 任一 owner 前先 `probeRecoveryWriteLock()`；R-101 锁不可得时直接抛错（runtime start/admit 捕获后 unavailable/unusable），不写 REQ-050 fence；REQ-050 锁不可得时 risk fence 事务回滚、R-101 未触；`admit` 捕获错误后 `recoveryState=undefined, unusable=true` 并返回无内部细节的 `{status:'unavailable',reason:'recovery-fence-failed'}`。
   - `start()` legacy 分支（未传 `recovery`）：打开 stores 后、设置 `current` 前检查 `acquired.r101.hasRecoveryMarker()` 与 `acquired.req050.hasRecoveryMarker()`；任一 true → `await close(); return 'unavailable'`，不暴露任何 facade、不清标记；重复 legacy start 同样拒绝。普通无标记 legacy 库路径零改动。
   - **O1 降级执行**：fresh 中 `r101().revoke` / `req050().revoke` 调 `withdrawRecoveryScope` 后，若返回 `status==='blocked'` 或 `reconfirmations.length===0`，调用 `commitRecovery(current,'blocked','unknown',[], updated.gateJson, updated.incarnation)`，把 REQ-050 `recovery_fence` 同步写为 blocked/closed/新 incarnation、清空 source grants/取消旧提醒、R-101 `recovery_state` 也以新 incarnation blocked/closed/`[]` 持久化，更新闭包 state 使所有旧 view/source/facade/global 操作立即 fence。
3. `packages/worknerve/src/infrastructure/req050-store.ts`：新增 `hasRecoveryMarker()`：只要 `recovery_fence` 有行、`recovery_fenced_intent` 有行、`risk_intent.cancel_reason LIKE 'recovery-%'` 或 `risk_due.cancel_reason LIKE 'recovery-%'` 任一成立即标记；关闭/查询异常 fail closed true。
4. `packages/worknerve/README.md`：重述 opt-in legacy 边界（普通无标记 legacy 兼容；有任一持久 recovery 标记的库 legacy `start()` 返回 unavailable、不暴露 facade、不清标记，必须 recovery-aware + 新显式 admit）；补充 O1 撤空降级、锁预检、双实例 supersede 与单写者/未测边界。
5. `tests/integration/dp03-runtime-recovery.test.mjs`：原 6 例保留并按新实现微调，新增 10 例（共 **16 个 `node:test` 用例**：O1、anti-bypass×2、状态损坏矩阵、WAL/SHM 故障矩阵、BUSY、双实例、SIGKILL、F3 superseded perception、O3 transient legacy retry）及辅助诊断输出，见下。
6. `docs/reports/WN-M3-DP03-HARDENING.md`（本报告，新增，含 F3/O2/O3 整改）；`docs/reports/WN-M3-DP03-RUNTIME.md` 顶部增加本硬化切片链接（不改写上一轮已交付报告内容）。

## 1. O1 关闭证据

实现语义：撤权撤空后 R-101 `recovery_state` 与 REQ-050 `recovery_fence` 必须同时为 `blocked`、`delivery='closed'`、`continuity='unknown'`、同一新 incarnation、`reconfirmations_json='[]'`；runtime 内存 state `status='blocked', admission='closed', delivery='closed', realtime=false, recoveryClaim='unverified', reconfirmations=[]`。`recoveryFresh()`/`recoveryFacadeAlive()` 另外要求 `reconfirmations.length>0` 作为第二道保护。

`DP-03 O1 regression` 实测（基于 `backup-claimed` 真实临时 SQLite/WAL）：
- blocked inc1 → `admit(FULL)` fresh inc2（A/R-101、A/REQ-050、T/REQ-050），A observations/risk ok、旧 `snapshotHead` ok。
- `r101().revoke('A')` ok → 仍 fresh inc2，reconfirmations `[A/REQ-050, T/REQ-050]`；`req050().revoke({subject:'A',source:'requirements'})` ok → 仍 fresh inc2，reconfirmations `[T/REQ-050]`；再 `req050().revoke({subject:'T',source:'deployments'})`（最后一项）ok。
- 最后撤权后：`state = {status:'blocked', admission:'closed', delivery:'closed', realtime:false, recoveryClaim:'unverified', continuity:'unknown', recoveryIncarnation:3, reconfirmations:[]}`。
- SQLite：R-101 `recovery_state = [['blocked',3,'unknown','closed','[]']]`；REQ-050 `recovery_fence = [['blocked',3,'unknown','closed']]`；R-101 `grant=[]`；REQ-050 `source_grant=[]`。
- 所有 subject A/B/T 的 observations/risk/r101 read 均 `unavailable`；新 facade `r101().snapshotHead()`、`r101().grant('A')`、`markSeen`、`req050().checkpoint(A/T)`、`risk().setConnectivity(disconnected)`、`risk().candidates/history` 全 `unavailable`；此前 fresh 时捕获的 `oldR101.snapshotHead()/revoke`、`oldRisk.setConnectivity/candidates` 也全 `unavailable`；`risk_source_state.connectivity` 仍 `connected`（全局 setConnectivity 未写入）；DB 两表仍 blocked inc3。
- close→重开：blocked inc4、reconfirmations=[]；A 不可读、`snapshotHead`/`setConnectivity` 不可用、`risk_source_state` 仍未写入；DB R-101 `[blocked,4,[]]`、REQ-050 fence `[blocked,4]`。
- 只有再次显式合法 `admit(FULL)` 才重新 fresh inc5；A 新基线 `events[0].seen=false`，旧 pending/claimed 仍无候选（A/T candidates 均 `ok,[]`）。

## 2. recovery-marked 库防 legacy 绕过证据

检测的持久标记（任一生效即拒绝 legacy）：
- R-101 `recovery_state` 任意行（blocked/fresh/损坏/未知 status 等，只要行存在）；
- REQ-050 `recovery_fence` 任意行；
- REQ-050 `recovery_fenced_intent` 任意行；
- REQ-050 `risk_intent.cancel_reason LIKE 'recovery-%'` 或 `risk_due.cancel_reason LIKE 'recovery-%'`。
从未启用 recovery 的新 legacy 库或旧临时库这些表为空/无 recovery-* 原因，不误伤。打开损坏/不可查询标记时 `hasRecoveryMarker()` fail closed true。

`DP-03 anti-bypass` 实测：
- **blocked marked DB**（recovery-aware start blocked inc1 后 close）：legacy `start()` 首次 `'unavailable'`，`legacy.r101()===undefined`、`legacy.req050()===undefined`、`r101Source===undefined`、`openView('A').query`/`openView('T').query(risk)` 均 `unavailable`；第二次 legacy start 仍 `unavailable`。**O2**：被拒后 `legacy.recovery().state()` 返回 `{enabled:false,status:'unavailable',admission:'closed',delivery:'closed',realtime:false,recoveryClaim:'unverified',reason:'recovery-marked-requires-recovery-mode'}`（不再称 legacy live；普通未标记 legacy 仍 legacy/realtime true）。标记未被清除：`recovery_state=[['blocked',1]]`、`recovery_fence=[['blocked',1,'closed']]`、grants/source_grant=[]、risk old intents 仍 canceled recovery-*。之后 recovery-aware 重开仍 blocked inc2、A/risk 全不可用。
- **fresh marked DB**（recovery-aware start→admit FULL→fresh inc2；A 新基线显式 `markSeen('seen-in-fresh-before-legacy-probe')` ok，`recovery_state` fresh inc2、REQ fence fresh inc2、R-101 grant A、source_grant 4 行、fresh seen 行均已持久）：legacy `start()` → `'unavailable'`、无 facade、view 查询 unavailable、重复 legacy start 仍拒绝；legacy 尝试后 `recovery_state` 仍 fresh inc2、`recovery_fence` 仍 fresh inc2，R-101/REQ-050 grants 与 fresh seen 行逐一 `deepEqual` 未变（legacy 不能读取旧 grant/seen/pending 也不能清标记或授权）。随后 recovery-aware 重开：option A 一律 **blocked inc3**、reconfirmations=[]、grants/source_grant=[]、旧 fresh seen 不可用；显式新 `admit(FULL)`→fresh inc4，A 新基线 `seen=false` 且代次更高，旧 `seen-in-fresh-before-legacy-probe` 命令配旧 fresh handle `stale-handle`，旧 pending/claimed 仍无候选；A history 旧 intent 仍 `recovery-pending-no-auto-resend`。
- **普通未启用 recovery 的 legacy 兼容**：全新临时库直接 legacy start worked，`fx.seedSeenSlice` 后 A observations ok、`recovery().enabled=false/state legacy`、A risk candidates=[pending]；`recovery_state`/`recovery_fence` 行数均 0。旧临时未标记备份（`backup-pending`）legacy 打开仍 ok、E1 seen=true、A pending 候选可见。既有 392 回归与完整集成 406 全通过，零回归。

`DP-03 anti-bypass markers` 独立标记变体（均在从未 recovery fence 的旧 backup-claimed 临时副本上仅注入一个标记）：

| 变体 | 注入标记 | legacy start | recovery-aware start | 之后 admit({}) |
| --- | --- | --- | --- | --- |
| r101-recovery-state-only | 仅 R-101 `recovery_state` blocked inc1 行 | unavailable，无 facade/view unavailable | started **blocked inc2**（读旧 incarnation 后 fence），grants/source_grant=[] | blocked inc3，两表新 incarnation 一致 |
| req050-recovery-fence-only | 仅 REQ-050 `recovery_fence` blocked inc1 行 | unavailable | started **blocked inc1**，清空旧 grants、取消旧 T claimed | blocked inc2 |
| req050-fenced-intent-only | 仅 `recovery_fenced_intent` 行 | unavailable | started **blocked inc1**，清空旧 grants、取消旧 pending/claimed | blocked inc2 |
| req050-recovery-reason-only | 仅 `risk_intent.cancel_reason='recovery-*'`（无 fence/state 行） | unavailable | started **blocked inc1**，清空旧 grants、取消剩余 reminders | blocked inc2 |

所有变体均 `legacy.r101()/req050()===undefined`、observations unavailable；recovery-aware 均先 blocked、零授权，且不把标记当 fresh/legacy 放行。

## 3. 最小合成故障/异常矩阵（真实 OS 临时 SQLite/WAL，PASS/FAIL/NOT RUN）

| 场景 | 实测结果 | 结论 |
| --- | --- | --- |
| 子进程强杀/非优雅退出（`DP-03 abrupt child process termination`） | 子进程（Node `--input-type=module` 加载构建后 backend）在临时副本 recovery-aware start blocked inc1 → admit FULL fresh inc2 → A fresh baseline 显式 markSeen('seen-child-before-kill') ok → 写 info 后立即 `process.kill(process.pid,'SIGKILL')` 不调用 `close()`。Windows 实测 `childStatus=1, childSignal=null`（进程被强杀，不是正常退出；**不是硬件断电**）。杀死后原始 DB 仍有 R-101 grant=[A]、fresh seen 行在 WAL。父进程 recovery-aware 重开：`start()='started'`，状态 **blocked/unknown inc3**、reconfirmations=[]；旧 child handle 提交 blocked 时 unavailable；DB `recovery_state=[blocked,3,'[]']`、`recovery_fence=[blocked,3]`、R-101/REQ-050 grants 清空、旧 A pending/T claimed 仍 canceled recovery-*、两库 `PRAGMA integrity_check` 均 `ok`。显式新 admit FULL→fresh inc4：A 新基线 E1 unseen、`authGeneration > child receipt generation`；旧 child handle `stale-handle`、旧命令+新 handle `conflict`、旧回执仅旧代次历史；risk A/T 候选均 `ok,[]`。 | **PASS**（进程强杀；不含真实断电） |
| `wal-garbage`（活库 DB+WAL+SHM 复制后两个 WAL 前 64 字节写 0xFF） | recovery-aware `start()='started'`，持久 **blocked/closed**；R-101/REQ-050 grants=[]；旧 pending/claimed 不呈可投递；所有入口 unavailable；`integrity_check=ok`。 | **PASS（started-blocked，零授权）** |
| `wal-truncated`（两个 WAL 截断到 100 字节，保留 SHM） | `start()='started'`，持久 **blocked/closed**，grants/source_grant=[]，旧提醒不可投递，入口 unavailable。 | **PASS（started-blocked）** |
| `missing-wal-stale-shm`（删除复制 WAL，保留过期 SHM） | `start()='started'`，持久 **blocked/closed**，grants 清空、旧提醒取消，入口 unavailable。 | **PASS（started-blocked）** |
| `missing-shm-wal-present`（删除 SHM，保留 WAL） | `start()='started'`，持久 **blocked/closed**，grants 清空、旧提醒取消，入口 unavailable。 | **PASS（started-blocked）** |
| `shm-garbage`（复制 SHM 前 64 字节写 0xAA） | `start()='started'`，持久 **blocked/closed**，grants 清空、旧提醒取消，入口 unavailable。 | **PASS（started-blocked）** |
| `db-only-no-wal-shm`（只复制活跃主 DB 单文件，无 WAL/SHM） | `start()='started'`，持久 **blocked/closed**，grants 清空、旧提醒取消，入口 unavailable。 | **PASS（started-blocked）** |
| `db-header-garbage`（主 DB 前 128 字节写 0xAA） | `start()='unavailable'`；runtime `recovery().state()` status unavailable、admission/delivery closed；`r101()/req050()===undefined`；openView unavailable；admit unavailable。 | **PASS（fail-closed unavailable）** |
| `invalid-reconfirmations-json`（fresh 标记库 `recovery_state.reconfirmations_json='{not-json'`, status fresh, inc9） | legacy `start()='unavailable'`；recovery-aware 第一次 `start()='unavailable'`（R-101 事务写修复 blocked 但 incarnation/risk fence 不一致→runtime unusable，零 facade）；第二次新 runtime `started` **blocked inc11**、grants 清空、旧提醒取消；无 fresh/授权。 | **PASS（首 unavailable / 重试 started-blocked）** |
| `fresh-with-empty-reconfirmations-and-invalid-gate`（fresh inc9 + reconfs `[]` + gate_json invalid） | legacy unavailable；recovery-aware 直接 `started` **blocked inc10**、grants 清空、旧提醒取消；重试仍 **blocked inc11**；不误判 fresh。 | **PASS（started-blocked）** |
| `unknown-recovery-status`（`PRAGMA ignore_check_constraints` 设 status='bogus', inc9） | legacy unavailable；recovery-aware 第一次 `start()='unavailable'`（runtime unusable）；重试 `started` **blocked**、零授权。 | **PASS（首 unavailable / 重试 blocked）** |
| `unknown-continuity`（continuity='mystery', inc9） | legacy unavailable；recovery-aware 第一次 `start()='unavailable'`；重试 `started` **blocked**、零授权。 | **PASS（首 unavailable / 重试 blocked）** |
| `malformed-recovery-state-schema`（DROP `recovery_state` 后重建只有 `id,status` 两列的畸形表） | 两库仍由 REQ-050 fresh fence 标记；legacy unavailable；recovery-aware 第一次与重试均 `start()='unavailable'`（打开/准备 owner 失败，零 facade）。 | **PASS（fail-closed unavailable）** |
| `missing-recovery-state-table-req-still-marked`（仅 DROP R-101 `recovery_state`，REQ-050 仍 fresh 标记） | legacy 仍 unavailable（REQ-050 标记）；recovery-aware 第一次 `started` **blocked inc1**、第二次 **blocked inc2**，grants 清空、旧提醒取消，不误判 fresh。 | **PASS（started-blocked）** |
| `malformed-recovery-fence-row`（REQ-050 `recovery_fence` status='bogus', inc9, gate_json invalid） | legacy unavailable（行存在）；recovery-aware 第一次 `started` **blocked inc3**、重试 **blocked inc4**（upsert 覆盖为 blocked），grants 清空、旧提醒取消。 | **PASS（started-blocked）** |
| BUSY：start 时外部连接对 R-101 `BEGIN IMMEDIATE` 持锁 | recovery-aware `start()='unavailable'`（probe 在 busy_timeout 后失败，未触任何 owner）；state unavailable/admission closed/delivery closed；r101()/req050() undefined；openView/admit unavailable；两库行级快照（recovery_state/fence 行、fenced_intent、grants、risk_intent/due、source_state）与持锁前 `deepEqual`；释放后新 runtime start **blocked inc1**，显式 admit fresh inc2。 | **PASS** |
| BUSY：start 时外部连接对 REQ-050 `BEGIN IMMEDIATE` 持锁 | recovery-aware `start()='unavailable'`；R-101 probe 只 BEGIN/ROLLBACK 未写；REQ-050 risk fence 事务失败回滚；两库快照未变；释放后 start blocked inc1、admit fresh inc2，两表一致。 | **PASS** |
| BUSY：已 fresh 实例 `admit()` 时分别锁 R-101 或锁 REQ-050 | `admit()` 返回冻结 `{status:'unavailable',reason:'recovery-fence-failed'}`，响应无 SQLITE/busy/locked/error 细节；runtime state unavailable/admission closed/delivery closed；旧 `snapshotHead/setConnectivity`/observations 全 unavailable；持锁前后两库完整快照 `deepEqual`（含 recovery_state/fence 行、gate_json、updated_at、fenced_intents、grants、intents/due、source_state），无半套状态；释放后新 runtime start blocked inc3、显式 admit fresh inc4，两表一致，A 可读。 | **PASS** |
| 两个 recovery-aware 实例先后（`DP-03 two recovery-aware instances` + `DP-03 F3 regression`） | 实例1 start blocked inc1→admit FULL fresh inc2，捕获 oldR101/oldRisk/oldView 且可读；fresh inc2 时 `r101Perception('A')`/`req050Perception('A'/'T')` 正常返回完整投影。实例2 start 在 SQLite 持久 **blocked inc3**，清 grants/fence；实例1 `state()` 变 `{status:'unavailable',reason:'recovery-state-superseded', admission closed/delivery closed}`，旧 view/query、oldR101.snapshotHead/revoke、oldRisk.setConnectivity、observations 全 unavailable；**F3**：实例1 `r101Perception('A')` 与 `req050Perception('A'/'T')` 均 `deepEqual {status:'unavailable'}` 且不含任何 original/next/occurrences/plannedDate/version/deployment 等数据字段；实例1 `admit()` 返回 `unavailable/runtime-unavailable`，不会写出双 fresh。两表 blocked inc3/grants=[]。实例2 显式 admit FULL→fresh inc4 后为唯一可读 fresh；实例2 新 perception 正常返回 A/T 数据、未确认 B unavailable；实例1 仍 superseded/unavailable、旧 facade 与两 perception 仍不可用、再 admit 仍拒绝；两表 fresh inc4，R-101 grant 仅 A，A 新基线 unseen。 | **PASS（同进程先后两实例；真正同时跨进程并发见 NOT RUN）** |
| 磁盘满 ENOSPC / 真实断电 / 内核崩溃 / 硬件故障 / 真实 Windows ACL 拒绝写 | 未在本次合成切片安全注入或需要真实宿主机/硬件权限，未执行。 | **NOT RUN** |
| 跨进程同时并发打开/同时 admit 的完整竞态矩阵（多进程同时争抢两库写锁） | 仅实测同进程先后两实例与外部连接持锁 BUSY；未做多进程同时竞态全矩阵。 | **NOT RUN** |

补充说明：`started-blocked` 的 WAL/损坏场景表示 SQLite 忽略/恢复出可打开的库（可能是 WAL 未 checkpoint 的 base 或恢复出的状态），而 recovery-aware option A 启动在开放任何 facade 前立即持久 blocked、清空全部 grants/source_grant、取消旧 pending/claimed/due 并 fence owner；测试同时验证所有入口 unavailable、无任何旧授权或可投递提醒。它不是“SQLite 损坏一定抛错”的证明，也不证明损坏场景下旧数据物理不可恢复（无抗回滚/可信锚点）。

## 4. 命令、退出码、测试与变异

环境：Windows `win32`、Node `v26.15.0`、`node:sqlite` SQLite `3.54.1`；OS 临时目录 `<os tmp>\worknerve-dp03-runtime-*`；全部合成公开数据。

| 命令（在 `m3-dp03-hardening2` 根目录） | 退出码 | 结果 |
| --- | --- | --- |
| `pnpm typecheck` | 0 | `tsc -p tsconfig.json` 无错误 |
| `pnpm build`（最终源码） | 0 | 4 项目成功；另以 `node ../../scripts/build.mjs` 分别直建 packages/worknerve 与 packages/dsh-plugin 确认未缓存的当前 dist |
| `pnpm architecture-check` | 0 | `Source graph: 43 modules, 109 declared edges`；36 pass / 0 fail |
| `pnpm test:integration`（O3 收尾后最终） | 0 | **`tests 408 / pass 408 / fail 0 / skipped 0`**，约 27.2 s（既有 392 + 本文件 16） |
| `node --test tests/integration/dp03-runtime-recovery.test.mjs`（O3 收尾后最终） | 0 | **16 pass / 0 fail**；输出 `DP03_CORRUPT_STATE_MATRIX` / `DP03_WAL_STATE_MATRIX` / `DP03_CHILD_KILL` 诊断 JSON（本报告矩阵数值来源） |
| `pnpm test:foundation` | 0 | 2 files / 18 tests passed |
| `pnpm test:handover` | 0 | 8 pass / 0 fail |
| `pnpm test:governance` | 0 | 49 pass / 0 fail |
| `git diff --check` | 0 | 无输出；提交后 status clean |

新增 `node:test` 用例（本文件 6→16）：
1. O1 撤空降级回归；
2. anti-bypass blocked/fresh marked DB legacy 拒绝 + recovery-aware 重开 blocked/新 admit + 普通 legacy 兼容；
3. anti-bypass 五种单一持久标记变体；
4. 状态损坏/迁移 7 变体矩阵；
5. WAL/SHM/恢复副本 7 变体故障矩阵；
6. BUSY/单写者 start/admit 锁矩阵；
7. 两 recovery-aware 实例先后 supersede；
8. 子进程 SIGKILL 强杀重开。
9. F3 superseded 实例 perception 隔离回归（含 blocked/fresh/legacy 正常路径校验）。
10. O3 同一 legacy runtime 瞬态获取失败→重试成功清理 stale refusal 回归。
前 6 例（含原 DP-03 RESTORE harness 1 例）继续全通过；旧 `dp03-restore.test.mjs` 1 pass 包含在 408 中。

关键变异（直接以未缓存 package build 重编译后运行本文件；`try/finally` 恢复原文并重建，`RESTORED_OK=True rebuilt=True`，恢复后复跑 16/16 + 完整集成 408/408）：
| 变异 | 退出码 | 捕获测试/断言 |
| --- | --- | --- |
| `M-O1-NO-DOWNGRADE`：`withdrawRecoveryScope` 空 remaining 不降级（`if (false)`）且 runtime 仅在 `updated.status==='blocked'` 时降级（回到旧 fresh+[] 窗口） | 1（预期） | O1 回归失败 |
| `M-LEGACY-BYPASS-MARKED`：legacy start 标记检查改为 `if (false)`（允许 legacy 打开标记库） | 1（预期） | anti-bypass locked/fresh、单标记变体、状态损坏矩阵均失败 |
| `M-CORRUPT-STATE-MIS-FRESH`：损坏 `parseRecoveryRow` 异常返回伪造 fresh inc9/重确认 A/R-101，且 start 对 existing fresh 自动重建（复合缺陷） | 1（预期） | 主恢复、F1、anti-bypass、状态损坏矩阵、BUSY、双实例、child kill 多例失败，其中状态损坏矩阵直接捕获损坏状态误 fresh |
| `M-NO-LOCK-PREFLIGHT-SPLIT-FENCE`：删除 `commitRecovery` 的 R-101 写锁 probe（R-101 锁时先写 REQ-050 fence 再失败留下半套状态） | 1（预期） | BUSY 矩阵失败（`r101 lock failure must not partially change either owner`，加强后的完整 recovery_state/fence 行快照捕获） |
| `M-F3-SCOPE-AND-PERCEPTION-MEMORY-ONLY`：去掉 `recoverySubjectAllowed/recoveryScopeAllowed` 的 DB-backed `recoveryFresh()` 守卫，并去掉 r101Perception/req050Perception 的显式 `!recoveryFresh()` 守卫（回到旧内存-only 路径） | 1（预期） | 新 `DP-03 F3 regression` 失败（实例1 superseded 后 perception 又读出数据，`deepEqual {status:'unavailable'}` 捕获） |
| `M-O2-REFUSED-LEGACY-STATE-NOT-RECORDED`：legacy 标记拒绝时不记录 refused reason | 1（预期） | anti-bypass 回归失败（`blocked-marked: refused legacy state must not claim live legacy delivery`） |
| `M-O3-STALE-REFUSAL-NOT-CLEARED`：删除成功 start 的 `legacyUnavailableReason = undefined` | 1（预期） | 新 `DP-03 O3 regression` 失败（第 1917 行重试成功后 state 仍 unavailable 的 `deepEqual` 捕获） |

- 说明：变异验证过程中发现 `pnpm build` 的 NX 本地缓存可能命中旧 dist，因此所有变异均改用 `packages/worknerve` 与 `packages/dsh-plugin` 的 `node ../../scripts/build.mjs` 直建并核对 dist；恢复原文后再次直建；最终 `pnpm typecheck`、architecture-check 36/36（43 modules/109 edges）、完整集成 408、foundation 18、handover 8、governance 49 全通过。未提交任何变异版本。

## 5. 残余、诚实边界与未证（重要）

- **仍不证明抗回滚、不自动检测恢复、无可信独立锚点。** 仍为 D1 选项 A 下合成保守 fail-closed 门禁；`current-trusted` 输入由宿主显式提供且策略不认证；不构建独立锚点/中心服务/不改变信任架构；不是生产恢复方案；DP-03 Architecture Risk 保留。
- **普通从未启用 recovery 的 legacy 旧副本无标记，仍无法自动识别/阻断。** 防绕过只对“至少存在一个持久 recovery 标记”的库生效：R-101 `recovery_state` 行、REQ-050 `recovery_fence`/`recovery_fenced_intent` 行、recovery-* canceled reminder/due 原因。一个从未被 recovery-aware 处理过的 legacy 备份（包括已有旧权限/旧 pending/旧 seen 的旧临时库）不含任何标记，legacy opt-out 仍按旧行为可打开——本报告与 README 均不宣称“所有旧备份默认安全”。只有宿主显式使用 recovery-aware 模式先 fence 过的库才带标记并受 legacy 拒绝保护。拥有数据库写权限者若同时删除/伪造全部持久标记（或恢复到从未标记的更旧副本），因无可信锚点仍无法自动检测；这属于残余，不宣称防篡改锚点。
- **direct owner API 非公开绕过不在运行时拦截范围。** 若包内部/测试直接 `openReq050Store` 等绕过受管 runtime 与 recovery-aware 模式，不经过本 legacy/epoch/fence 门禁；本切片只保证受管 runtime 入口（legacy/recovery-aware）与 owner 持久行/标记语义。真实 DSH 宿主/进程身份/IPC/ACL 未接入。
- **故障矩阵边界**：子进程强杀实为 `process.kill(pid,'SIGKILL')`，Windows 观测 `status=1/signal=null`，不是硬件断电、内核崩溃或磁盘落盘保证；WAL/SHM 故障为文件级覆盖/截断/删除合成变体，`started-blocked` 场景证明 recovery-aware 启动零授权/旧提醒不可投递，不证明 SQLite 介质损坏下数据可恢复；db-header 损坏测试观测 `unavailable` fail closed。磁盘满/ENOSPC、真实断电、硬件故障、真实 Windows ACL、跨进程同时竞态全矩阵、SQLITE_FULL/IO 注入 **NOT RUN**，不得视为已证。
- **并发边界**：单写者/单进程假设；实测外部连接 `BEGIN IMMEDIATE` 持锁下 start/admit fail closed 且无半套持久状态；同进程先后两个 recovery-aware 实例由 SQLite 持久 state + DB-backed epoch 检查 supersede 第一实例。真正跨进程同时打开/同时 admit 的竞态全矩阵 **NOT RUN**；不宣称多写者安全或分布式锁。`probeRecoveryWriteLock` 仅在 R-101 提交前预检，极端情况下若外部锁在 probe 与 commit 之间瞬时变化仍可能进入既有 `try/catch` fail-closed 路径（runtime unusable/unavailable、需重开），未做全时序故障注入。
- **O1 范围**：只处理经 runtime recovery-aware facade `r101().revoke` / `req050().revoke` 撤权撤空；直接 owner/DB 手改不在运行时拦截范围。降级后需新显式 admit 才能重新 fresh；旧提醒/旧确认不复活；同一 incarnation 新事件正常，但每次 recovery-aware 重启一律 blocked，新提醒跨重启成为 history-only（详见 `WN-M3-DP03-RUNTIME.md`）。
- **未测真实宿主/企业/凭据/外网/真实外发渠道/部署/发布/M4；未跑浏览器 Playwright、`test:host`/`test:host:client`。** 仍为公开合成数据、OS 临时 SQLite/WAL、选项 A 有界切片；**不宣称 #71 全部通过、DP-03 完成或生产恢复安全。**
- 用量：模型/令牌/预算 **Unknown**。结束时区 Asia/Singapore（SGT）；最终文档提交时间见交付回执。
