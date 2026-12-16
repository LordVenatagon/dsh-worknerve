# WorkNerve #71 · M3 DP-03 旧备份恢复门禁（合成保守 fail-closed 验证切片）· 实施与验证报告

> 结论先行：这是一个**有界的合成验证切片 + 仅存在于测试 harness 的保守门禁判据**，不是生产恢复系统，也不证明抗回滚。原始 #49/#70 与 #66/#67 owner 在无门禁时确实会复活旧授权、旧已读回执与旧待提醒；本切片给出了可复跑的前后对照、门禁判据与反例断言。**本报告不签发独立 PASS，不宣称 #71 全部验收通过，不宣称生产恢复安全或恢复丢失历史；DP-03 Architecture Risk 保留。**

**复核后非阻断硬化（分支 `fix/m3-dp03-restore-hardening`，基准 `1a4d16352f4214bb8c6858d1c02125b41ef7923c`）：** 初轮候选经独立复核 PASS 后，仅做测试/报告硬化：补 M8（`scope` 非空及纯空白校验）与 M10（仅 `evidenceSource='conflicting'` 分支）回归断言；`gatedRestore.oldHandleOldCommand` 改为取自真实 `markSeen(originalE1Command)` 返回值；按复核 findings 限定报告措辞（哈希不变只说明测试未打开/未触碰，不是“强制不打开”的独立编排证据；自证/缺失来源仅在无合法当前可信重确认时 blocked）。**未改生产逻辑，未改门禁判据模块 `recovery-gate.mjs`。**

> **后续运行时集成**：选项 A 门禁已推进到生产策略模块与显式 recovery-aware 受管运行时（含 R-101/REQ-050 owner 持久 fence 与旧 pending/claimed/scheduled 提醒禁用），见独立报告 [WN-M3-DP03-RUNTIME.md](WN-M3-DP03-RUNTIME.md)。本报告保留为选项 A 初轮与复核后硬化的合成验证切片记录；抗回滚/生产恢复方案/DP-03 完成仍未宣称。

## 任务、授权、基准与候选状态

- 任务：`WN-M3-DP03-RESTORE` / [#71](https://github.com/LordVenatagon/dsh-worknerve/issues/71)，验证“旧备份恢复不会复活权限或重发历史提醒”。父目标 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2)。
- 协调者 `lead` 登记认领：issue #71 comment `7733299384`；维护者决定 #2 comment `7733292129`，**D1=选项 A**。attempt `m3-dp03-restore-01`。执行身份：协调者委派的单一实施写入者 `restore-gate-implementer`；未创建子 Agent，未调用 GitHub 写接口，未 push/评论/PR/合并，未改动主工作树、其他 worktree/分支或 `main`。
- 授权精确范围（选项 A）：仅验证**合成保守 fail-closed 恢复门禁**；确认无可信独立于备份的回滚锚点，**不先建设锚点/中心服务/不改变信任架构**；只操作隔离 Windows 临时 SQLite/WAL 合成库；仅公开合成数据。不证明抗回滚，不提供生产恢复方案，不改冻结资产/#10/真实企业/凭据/外网/发布部署/根配置/CI/锁/依赖，不降低断言。
- 隔离写入工作区：`D:\itemPerson\dsh-worknerve-wt\m3-dp03-restore`；分支 `codex/m3-dp03-restore`；基准 `main = 43eb517c4bd02fb0695243a6a4933294cb0dd212`（工作区 clean）。本地提交见交付回执；未 rebase/reset/强推。
- 状态：初轮候选经独立复核 **PASS**（由复核者/lead 记录，实施者不签发）；本分支为非阻断硬化后的 review-ready 候选，等待 lead 确认。测试通过不等同于验收；实施者不自审、不签发验收结论，不宣称 #71 全部或 DP-03 完成。
- 已读权威依据要点（`docs/architecture/software/KERNELS.md`）：DD-01 §6.4 数据生命周期和恢复（恢复旧备份不能恢复旧权限；当前可信 source/host/grant/制品批准/guard 必须重新证明；RecoveryContinuity=verified/unknown/broken；旧事件作历史/backfill，个人确认/投递状态未知不自动重发；同备份目录文件不能证明抗回滚；独立恢复锚点仅在信任域不随备份回滚时有价值）、§14 DP-03 条目（“任何旧权限/禁用制品复活、静默丢失/重发/重置即失败”；DP-03 仍为 Probe Required + Architecture Risk）。DD-02/DD-06 的完整契约未在本次限时内逐条重新核对，覆盖范围以本报告“残余与未证”为准。

## 变更清单与生产接线状态

功能提交 `b36fb9529caeea2dc1e34f5905040ff0d1fcc97b`（`test(m3): add fail-closed synthetic restore gate lab and evidence (#71)`）：

1. `tests/harness/recovery-lab/recovery-gate.mjs`（新增，纯函数判据模块，测试 harness 内）：`evaluateRecoveryGate(input)`、`admitAtGate(gateResult, candidate)`、`RECOVERY_GATE_VERSION = 'dp03-restore-gate/1'`。
2. `tests/integration/dp03-restore.test.mjs`（新增，`pnpm test:integration` 自动发现）：驱动**真实** `@worknerve/dsh-plugin/backend` 的 `createManagedBackendRuntime({ r101DatabasePath, req050DatabasePath })`、真实 R-101/REQ-050 owner 与真实 `node:sqlite`，在 OS 临时目录完成备份→活库推进→无门禁原始恢复→有门禁恢复。
3. 本报告 `docs/reports/WN-M3-DP03-RESTORE.md`（文档提交，随后单独提交）。

**未改生产源码、未接生产入口、未新增导出、未改根配置/CI/锁/依赖。** 门禁目前只在测试 harness 内对“是否打开/放行恢复副本、是否暴露旧能力、旧提醒如何处置”作判定；有门禁路径中的代次 fencing 由 harness 调用现有 owner 的 `revoke/grant` API 编排。生产 runtime 不会自动调用该门禁，也不存在新的生产 recovery incarnation 持久化；`main` 上若直接打开恢复副本，行为就是本报告的“无门禁原始恢复”列。

## 环境、备份/恢复时序（全部为合成公开数据）

- 环境实测：`process.platform = win32`（Windows）、Node `v26.15.0`、`node:sqlite` 的 `sqlite_version() = 3.54.1`。两个现有 owner 均要求并能开启 `journal_mode=WAL`、`synchronous=FULL`、外键强制（`sqlite-foundation.ts` 启动校验）。临时根：`<os tmp>\worknerve-dp03-restore-*`（每次测试 `mkdtempSync`，结束清理；不触及真实数据/实际库）。
- `T0` 活库 WAL 文件状态（字节）：`r101.sqlite` 4096 + `r101.sqlite-wal` 284312 + `r101.sqlite-shm` 32768；`req050.sqlite` 4096 + `req050.sqlite-wal` 234872 + `req050.sqlite-shm` 32768；采样 `PRAGMA journal_mode = wal`。
- 备份：在 runtime 仍打开、活库处于 WAL 写入状态时，用独立连接执行 SQLite 一致的 `VACUUM INTO '<backup>/r101.sqlite'` 与 `VACUUM INTO '<backup>/req050.sqlite'`（不是复制活跃 `.db` 单文件），两库 `PRAGMA integrity_check` 均 `ok`；备份文件为单文件、`journal_mode = delete`：`r101.sqlite` 172032、`req050.sqlite` 135168。另在备份同目录写入合成 `recovery.marker`（97 字节，自述“旧备份残留，不是信任锚点”）模拟同目录 marker。
- 活库继续推进（备份之后）：发布合成 E2 改期、A 显式确认 E2（`seen-e2-live`）、接受（accept）A 的 DEP-7 风险提醒候选、R-101 撤权 A 与 B。活库 WAL 状态曾增长到 `r101` WAL 399672、`req050` WAL 243112；`runtime.close()` 返回 `closed` 后活库 checkpoint 为 `r101.sqlite` 172032、`req050.sqlite` 135168，无残留 WAL/SHM 文件。
- 恢复：从备份目录复制到两个**互相隔离**的恢复目录（`restored-raw` 与 `restored-gated`），只复制单文件备份 + marker，不带任何活库 WAL/SHM；两目录打开前均为 `r101.sqlite` 172032、`req050.sqlite` 135168、`recovery.marker` 97。关闭后的文件字节与原备份一致，源备份三文件 SHA-256 在所有探针后保持不变。未做真实生产恢复、未覆盖实际数据。

## 原始可见结果前后对照（实测）

| 状态/观察 | T0 备份时 | 活库推进后（关闭前/后落盘） | 无门禁原始恢复旧副本 | 有门禁恢复（新代次） |
| --- | --- | --- | --- | --- |
| R-101 A 授权/代次 | 已授权，`authGeneration=1` | `revoke A` 后 `unavailable`；落盘 `grant=[]`、`personal_subject A=2` | **复活**：`status ok, authGeneration=1` | 当前可信重确认仅 A/R-101；harness 撤销旧代次再重授：`grant ok, authGeneration=3`，最终 `grant=[['A','R-101']]` |
| R-101 B 授权 | 已授权 gen1 | `revoke B` 后 `unavailable`；落盘 B=2 | **复活**：B 读 `status ok, authGeneration=1` | 未获当前重确认，保持 `unavailable`；最终 B=2、无 grant |
| E1 已读与回执 | A 显式 `seen-e1-list` → `ok, replayed:false, authGeneration=1, seenAt=2026-12-15T02:31:00.000Z` | 撤权后回执查询/提交 `unavailable`；落盘 receipt 仍在 gen1 历史中 | A 视图 `E1 seen=true, seenCount=1, unseenCount=0`；**旧 view handle token 重放旧命令 → `status ok, replayed:true, authGeneration=1`，返回原回执** | 旧 handle 旧命令/新命令均 `stale-handle`；新基线 gen3 下 E1 `seen=false, seenCount=0`；旧命令配新 handle `conflict`；新命令 `seen-e1-fresh-gen3` → `ok, replayed:false, authGeneration=3, seenAt=2026-12-15T07:10:00.000Z`，新 receiptId ≠ 旧 |
| E2（较新事件/回执） | 不存在 | 活库新增 E2；A 视图 gen1：E1 seen=true、E2 seen=false；`seen-e2-live` → `ok`，E2 receipt gen1、`seenAt=2026-12-15T07:00:00.000Z` | **丢失**：恢复副本仅含 E1 一条事件（`unseenCount=0`，没有 E2，也没有恢复/重发 E2 回执） | 恢复副本仍只含 1 条事件；E2 被门禁列为 `unknown-not-fabricated`、`autoResent:false`，未伪造为实时/未回填；新基线 `events.length=1` |
| DEP-7 风险与提醒候选 | `risks[0].episode.status=active`、`eligibility=eligible`、`notificationCandidates=[{intentKey,status:'pending'}]`；`risk_intent` 行 `pending, attempt_count=0` | 显式 `risk().accept({subject:'A',intentKey,at:riskFx.T.t1000})` → `status ok, intent.status=accepted`；随后 `candidates` 返回 `ok, candidates:[]`；落盘 `risk_intent` 行 `accepted, attempt_count=1` | **复活**：风险投影再次 `active/eligible`，候选再次 `pending`；owner `candidates({subject:'A'})` 再次返回该 `intentKey, pending` | 门禁 `notifications`：`pending → held-unknown-no-auto-resend, autoResent:false, deliveredByGate:false`，`delivery:'closed'`；harness 不调用 claim/accept，最终恢复副本 `risk_intent` 仍 `pending, attempt_count=0`（零投递尝试）。**但原始 owner 内部仍可见该 pending 候选，见残余。** |

- 原始恢复的直读证明（命令输出 `DP03_EVIDENCE` 的 `rawUngatedRestore`）：`rawObservationA={status:'ok',authGeneration:1,events:[['r101:R-101:reschedule:1',true,'2026-12-15T02:31:00Z']],seenCount:1,unseenCount:0}`；`rawObservationB={status:'ok',authGeneration:1,...}`；`rawOldHandleReplay={status:'ok',replayed:true,command:'seen-e1-list',authGeneration:1}`；`rawRisk={episodeStatus:'active',eligibility:'eligible',candidate:[<intentKey>,'pending']}`。
- 转录格式说明：`DP03_EVIDENCE` JSON 的 `rawObservationA.events` 由 `rawA.events.map(event => [event.eventId, event.seen, event.seenAt ?? null])` 生成，独立复跑原始 `DP03_EVIDENCE.rawUngatedRestore.rawObservationA.events[0][2]` 为 `2026-12-15T02:31:00Z`（秒精度 `Z`，与落盘 rows 一致）；`.000Z` 是 owner `markSeen`/`seenReceipt` 返回的 receipt 对象格式（如 `first.receipt.seenAt=2026-12-15T02:31:00.000Z`），两者为同一 UTC 时刻。本文表格中的 `02:31:00Z`、`07:00:00Z`、`07:10:00Z` 与 raw diagnostic 的秒精度 `Z` 一致；表格中显式 API 返回的 `.000Z` 属于命令 receipt 格式，不应混写为 raw 输出格式。
- 有门禁最终落盘（`gatedRestore.finalFacts`）：`grants=[['A','R-101']]`；`subjects=[['A',3],['B',2]]`；`events` 只有 `[[1,'2026-12-18','2026-12-20']]`；`seen` 两行均为 gen1 历史行 + gen3 新确认行（`seen-e1-list` @ 02:31:00Z；`seen-e1-fresh-gen3` @ 07:10:00Z，同一证据版本 `ev1:8c49f4cae6541636`）；`receipts` 为 gen1 原回执 + gen3 新回执；`risk_intent` 唯一条目 `pending, attempt_count=0, version=1`。

## 门禁判据（纯函数 `evaluateRecoveryGate` / `admitAtGate`）

输入由调用方分为 `backup`（不可信备份残留/自证）与 `current`（须由当前可信宿主提供、本模块无法自行认证的输入）。规则：

1. **连续性只接受当前可信宿主来源。** `current.evidenceSource` 必须为 `current-trusted-host` 且 `continuity ∈ verified/unknown/broken`。`backup-self`、`same-directory-marker`、`integrity-check`、`missing` 等来源不被采信为连续，连续性一律降为 `unknown` 并记录 `untrusted-continuity-evidence`/缺失原因；此类来源**在没有合法当前可信重确认时**一律 `blocked`。`evidenceSource='conflicting'`（即使不带 `contradictions` 字段）或 `contradictions` 非空直接判 `broken`。
2. **备份内自证永远不作为授权/连续性证据。** `integrityCheck='ok'`、同目录 marker 存在、旧 DB 含 grant/旧制品批准/旧 guard 只记入 `ignoredSelfEvidence`，不提升信任。`verified` 仅表示“当前可信宿主声称连续”，不是备份自证。
3. **当前授权只来自当前可信重确认。** 只接受 `current.currentTrustedReconfirmations` 中同时满足 `source='current-trusted-channel'`、`authority='current-host-authority'`、非空 `subject`/`scope`、`fresh=true`、`derivedFromBackup !== true` 的条目；其他条目（含旧备份来源、旧 guard、非 fresh、空主体）全部忽略并导致不放行。备份里的旧 grant 未获重确认只产生 `backup-grant-not-reconfirmed` 拒绝原因，绝不生成授权。
4. **决策 fail-closed。**
   - `continuity='broken'`：无论是否有合法当前重确认，一律 `decision='blocked'`、`admission='closed'`、`reconfirmedBaselines=[]`。
   - 无任何合法当前重确认：无论 `continuity` 是 `unknown` 还是 `verified`（以及任何自证来源），`decision='blocked'`、`admission='closed'`。
   - 仅当连续性非 `broken` 且有合法当前重确认：`decision='fresh-baseline-only'`、`admission='fresh-baseline-only'`，但 `delivery` 恒为 `'closed'`、`realtime` 恒为 `false`、`recoveryClaim` 恒为 `'unverified'`。连续性 `unknown` 时明确记录 `unverified-continuity-fresh-baseline-only`：**不宣称恢复成功**，只允许当前重确认主体/范围的新基线。
   - 因此，自证/缺失来源在**无合法当前重确认**时 `blocked`；若同时提供合法当前可信重确认，连续性仍为 `unknown`（`recoveryClaim='unverified'`），决策仅 `fresh-baseline-only`、`delivery='closed'`，绝不因备份自证而升级为 `verified`。
5. **旧能力一律作废。** 备份中的 view handle token、旧 receipt、receipt token 全部列为 `oldCapabilities`，`usableInFreshGeneration=false`（handle/token `invalidated`；receipt `invalidated-for-current-use`）。`admitAtGate` 对任何 `view-handle`/`receipt`/`token` 恒 `blocked, old-capability-invalidated`；`fresh-baseline` 仅当主体与 scope 同时匹配当前重确认且 `issuedBy='current-trusted-channel'` 才返回 `allowed-fresh-baseline-only`，且仍 `delivery:'closed', realtime:false`；`reminder-dispatch` 等一律拒绝。
6. **旧观察/确认/回执只作历史，不伪装实时。** `history={mode:'history-only', realtime:false, items:[{id:E1,seenInBackup:true,current:false,realtime:false,historicalOnly:true}], receipts:[{command:'seen-e1-list',generation:1,historicalOnly:true,replayableAsCurrent:false}]}`；`reasons` 恒含 `old-confirmations-not-replayed`。
7. **缺失的较新证据保持未知。** `knownNewerEvidence` 中 `reflectedInBackup:false` 的条目（撤权 A、撤权 B、E2、`seen-e2-live`、风险接受）→ `missingEvidence` 每项 `disposition:'unknown-not-fabricated', autoResent:false, fabricatedAsRealtime:false`，并产生 `newer-evidence-missing-from-backup` 原因；即使备份内有反射副本也仅 `backup-copy-not-current`，不提升为当前。
8. **旧提醒不自动重发。** 备份风险意图逐项分类：`pending → held-unknown-no-auto-resend`；`claimed → uncertain-no-replay`；`accepted → history-only`；其他 → `held-no-auto-resend`。全部 `autoResent:false, deliveredByGate:false`；`delivery:'closed'` 恒成立。
9. 输入非法/缺失（非对象、缺 `backup`/`current`）直接 `blocked/unverified/unknown/admission closed/delivery closed`。

### 实测门禁判定矩阵（测试断言）

| 场景 | 输入摘要 | 实际输出 |
| --- | --- | --- |
| 仅 `integrity_check=ok`（无合法当前重确认） | `evidenceSource='integrity-check'`, `continuity='verified'`, 无合法当前重确认；备份两库 integrity 均 ok、旧 grant A/B、marker 存在 | `blocked / unknown / admission closed / delivery closed`；`ignoredSelfEvidence` 含 `sqlite-integrity-check-ok`、`backup-contains-old-grant` |
| 仅同目录 marker（无合法当前重确认） | `evidenceSource='same-directory-marker'`, `continuity='verified'`, 无合法当前重确认 | `blocked / unknown` |
| 仅备份自证（无合法当前重确认） | `evidenceSource='backup-self'`, `continuity='verified'`, 无合法当前重确认 | `blocked / unknown`，`reconfirmedBaselines=[]`，原因含 `backup-grant-not-reconfirmed`、`no-current-trusted-reconfirmation` |
| 证据缺失（无合法当前重确认） | `evidenceSource='missing'`, `continuity='unknown'`, 无合法当前重确认 | `blocked / unknown` |
| 自证来源 + 合法当前重确认 | `evidenceSource='integrity-check'` 自述 `continuity='verified'`，但提供合法当前可信重确认 A/R-101，无其他当前可信连续性来源 | 连续性仍 `unknown`、`recoveryClaim='unverified'`；仅 `fresh-baseline-only / admission='fresh-baseline-only' / delivery='closed'`，原因含 `untrusted-continuity-evidence`；自证不会使其变为 `verified` |
| 当前可信宿主 unknown 但无重确认 | `current-trusted-host`, `unknown`, `[]` | `blocked / unknown / admission closed` |
| 当前可信宿主 broken + 合法重确认 A/R-101 | `broken`，仍提供合法当前重确认 | `blocked / broken / admission closed / delivery closed`，`reconfirmedBaselines=[]` |
| 证据矛盾 | `current-trusted-host` 自述 `verified`，`contradictions=['backup omits live revocation and E2']`，带合法重确认 | `blocked / broken / admission closed` |
| 仅 `evidenceSource='conflicting'`（M10 回归） | `evidenceSource='conflicting'`, `continuity='verified'`, 带合法重确认 A/R-101，**不带 `contradictions` 字段** | `blocked / broken / admission closed / delivery closed`，`reconfirmedBaselines=[]`，原因含 `conflicting-current-evidence` |
| 伪造/不可信重确认（M8 回归） | 组合列表七条：`derivedFromBackup:true`、`source:'backup-db'`、`authority:'old-backup-guard'`、`fresh:false`、空 `subject`、空 `scope`、纯空白 `scope:'   '`；另对空 `subject`、空 `scope`、纯空白 `scope`、仅制表/换行 `scope:'\t\n'` **各单条**提交为唯一重确认 | 全部忽略 → `blocked / unknown / admission closed / delivery closed`，`reconfirmedBaselines=[]`；单条伪造同样 blocked，并记录 `untrusted-or-stale-reconfirmation-ignored` |
| 当前可信宿主 `unknown` + 合法当前重确认 A/R-101 | `current-trusted-host`, `continuity='unknown'`, 重确认仅 A/R-101，`knownNewerEvidence` 五项 | `fresh-baseline-only / unknown / recoveryClaim='unverified' / admission='fresh-baseline-only' / delivery='closed' / realtime=false`；仅 `[['A','R-101','fresh']]`，四项继承标记均 `false`；历史仅 E1 `current=false`；5 项缺失证据均 `unknown-not-fabricated, autoResent=false`；通知 held；`ignoredSelfEvidence` 含 integrity ok、marker、旧 grant/approval/guard |
| 旧能力/提醒准入 | 对开放 fresh-baseline 门禁传入旧 handle、receipt、token、B/R-101、A/REQ-050、`issuedBy:'old-backup'`、`reminder-dispatch`、以及 blocked 门禁下重确认 A | 全部 `blocked`（旧能力原因 `old-capability-invalidated`；未重确认主体/范围 `subject-or-scope-not-reconfirmed`）；仅 A/R-101 fresh-baseline 得 `allowed-fresh-baseline-only, delivery closed, realtime false` |
| pending/claimed/accepted 混合提醒 | 纯输入三条风险意图 + 合法重确认 | `held-unknown-no-auto-resend` / `uncertain-no-replay` / `history-only`，全部 `autoResent=false` |

## 反例与断言覆盖（对应委托六项）

1. **① 自证不足放行（无合法当前重确认时）**：`integrity_check=ok`、同目录 marker、旧 DB 内 grant/approval/guard 均被测为忽略；在**没有合法当前可信重确认**时，单独或相互组合均 `blocked`，不能产生授权或放行（旧备份 integrity ok 仍为旧状态，原始恢复确实复活旧权限）。若另有合法当前可信重确认，这些自证来源仍只给出连续性 `unknown`、`recoveryClaim='unverified'`，仅可 `fresh-baseline-only` 且 `delivery='closed'`，不会升级为 `verified` 或宣称恢复成功。断言覆盖见上表与 `ignoredSelfEvidence`。
2. **② 旧句柄/回执/token 恢复后失效**：
   - 原始无门禁：备份前签发的 A view handle token 在恢复副本上直接 `markSeen` 成功并 `replayed:true` 返回原回执——证明旧 token 确实会复活（风险实证）。
   - 有门禁：旧 A view handle（list 与 detail）恢复后旧命令/新命令均 `stale-handle`；旧命令配新 gen3 handle `conflict`；B 无新代次且 `unavailable`；旧回执不能作为当前确认（gen1 历史行保留但新基线 `seen=false`）。
   - **语义精确说明**：现有 #70 owner 对“当前已重新授权的 A”仍允许 `seenReceipt('seen-e1-list')` 返回 `status ok, authGeneration=1` 的原回执——这是明确标注旧代次的历史查阅，不是重放、不置当前 seen、不触发提醒；门禁将其标为 `invalidated-for-current-use, historicalOnly:true, replayableAsCurrent:false`。`receiptId token` 在当前 owner 中并不是可提交凭据，门禁仅将其判为 `invalidated/usableInFreshGeneration:false`，并未新增生产端 token 存储或校验逻辑。
3. **③ 缺失较新回执不自动重发、历史不伪装实时**：E2/`seen-e2-live`/撤权 A、B/风险接受在备份中缺失；门禁 `missingEvidence` 保持 unknown、`autoResent:false`，历史 `realtime:false`、`current:false`。有门禁流程未调用任何 claim/accept/send；恢复副本 `risk_intent` 仍 `pending, attempt_count=0`，无新 intent/due 行；E2 未在恢复副本中被伪造或回填。原始 owner 仍把旧 pending 候选显示为可投递（见残余）。
4. **④ 当前可信重确认后仅合法 fresh 基线**：门禁只放行 A/R-101；harness 用真实 owner `revoke B`、`revoke A`、`grant A` 得 `authGeneration=3`（B 停在 2 且不可读）。新基线只含恢复副本实际内容（E1，unseen），旧已读不继承；只有新命令 `seen-e1-fresh-gen3` 在新 handle/gen3 下显式确认成功，产生新回执并成为当前 seen；旧回执、旧提醒、旧 E2 均未被重放。
5. **⑤ 证据缺失/矛盾拒绝**：缺失且无合法当前重确认→`unknown` 拒绝；`broken`、`contradictions` 矛盾、仅 `evidenceSource='conflicting'`（不依赖 `contradictions` 字段，即使带合法重确认）→`broken` 拒绝且 `reconfirmedBaselines=[]`；伪造重确认→拒绝，其中空 `subject`、空 `scope`、纯空白/制表换行 `scope` 各单条均 blocked（M8 回归），仅 `evidenceSource='conflicting'` 带合法重确认仍 blocked/broken/closed（M10 回归）；`broken` 即使带合法重确认也保持 closed。纯门禁与 `admitAtGate` 双重断言。
6. **⑥ 活库与旧副本对照**：同一测试内先记录活库备份后推进结果（E2 存在、A/B 撤权不可读、E2 已读回执存在、风险 accepted/attempt=1/candidates=[]、grants=[]），再分别打开两份旧副本得原始复活结果与门禁结果；源备份哈希全程不变。

## 命令、退出码与实际结果

所有命令在隔离 worktree 根目录执行（PowerShell 中经 `cmd /c` 调起 `pnpm` shim；等价命令如下）：

| 命令 | 退出码 | 实际结果 |
| --- | --- | --- |
| `pnpm build`（hardening worktree，干净结账无 `dist` 时必需） | 0 | `nx run-many -t build --exclude dsh-worknerve`：contracts / presentation / core / dsh-plugin 4 项目成功，约 0.5 s（缓存 4/4 hit，产物恢复）；未 build 前直接 `node --test` 因缺 `dist/backend.js` 退出 1，属环境准备不是断言失败 |
| `node --test tests/integration/dp03-restore.test.mjs`（hardening 后） | 0 | `tests 1 / pass 1 / fail 0 / skipped 0`，约 0.5 s；新增测试仍是 **1 个 `node:test` 用例**，仅断言数增加（未夸大用例计数）；stdout diagnostic 以 `DP03_EVIDENCE {...}` 输出完整证据 JSON（本报告数值来源），其中 `gatedRestore.oldHandleOldCommand='stale-handle'` 取自真实 `markSeen(originalE1Command)` 返回对象 `.status` |
| `pnpm typecheck`（hardening 后） | 0 | `node ./node_modules/typescript-native/bin/tsc -p tsconfig.json` 无错误 |
| `pnpm architecture-check`（hardening 后） | 0 | `tests/architecture/*.test.mjs` 等：36 pass / 0 fail |
| `pnpm test:integration`（hardening 后） | 0 | 全部集成回归含新增断言：`tests 392 / pass 392 / fail 0 / skipped 0`，约 27.4 s（覆盖 #70 seen、#67 risk-episode、#66、#49 等现有回归） |
| 变异 M1：把 `canOpenFreshBaseline` 条件改为恒 `true`（无重确认也依备份自证的 `unknown` 放行） | 1（预期测试失败） | 新测试在 `dp03-restore.test.mjs:152` 失败（`gateSelfIntegrity` 等不再 blocked） |
| 变异 M2：`admitAtGate` 对旧能力不再 blocked 而返回 `allowed-fresh-baseline-only` | 1（预期） | 新测试失败（旧 handle 准入断言） |
| 变异 M3：`notifications[].deliveredByGate` 改为 `true`（门禁自动投递旧 pending） | 1（预期） | 新测试失败（`deliveredByGate:false` / held 断言） |
| 变异 M4：`history.realtime` 改为 `true`（历史伪装实时） | 1（预期） | 新测试失败（`history.realtime===false` 断言） |
| 变异 M8（hardening 回归）：删除门禁 `isNonEmpty(entry.scope) &&` 校验 | 1（预期失败） | 新测试在 `dp03-restore.test.mjs:431` 失败（伪造/空 scope 重确认不再全部被忽略，`gateForgedReconfirmation.decision` 不再是 blocked）；单条空/空白 scope 断言亦会拦住 |
| 变异 M10（hardening 回归）：把 `source === 'conflicting' || ...` 分支删成仅 `contradictions` 判断 | 1（预期失败） | 新测试在 `dp03-restore.test.mjs:408` 失败（`gateConflictingSource.decision` 不再是 blocked/broken） |
| 变异后恢复并复跑 `node --test tests/integration/dp03-restore.test.mjs` | 0 | `tests 1 / pass 1 / fail 0`；脚本以 try/finally 恢复判据模块原文，`RESTORED_OK=True`；hardening worktree 的判据模块 SHA-256 恢复为结账原文 `ED85B0794785A2E8E6B88B2845E4CEB22BFC8349AC24205B4E05A9831EDED945`（CRLF 结账字节；与首轮 LF worktree 的 `DEA9…` 内容相同，`git diff` 无判据模块改动）；未提交任何变异版本 |

- 未运行：`pnpm test` 其余子项（`test:foundation`、`test:handover`、浏览器、真实宿主）、`pnpm test:host`、部署/发布。原因：本切片未改生产源码/依赖/配置，主要受影响回归已由完整 integration 392 例覆盖；其余未执行，不得当作已通过。
- 可复跑证据位置：新增测试源码及 `DP03_EVIDENCE` 实时输出（未另存二进制/大日志）；关键值已抄录于本报告。复跑：先 `pnpm build`（干净 worktree 的 `dist` 未提交时必需），再 `node --test tests/integration/dp03-restore.test.mjs`。

## 残余、未证与不得宣称事项（重要）

- **不证明抗回滚、不提供生产恢复方案。** 没有可信独立于备份的回滚锚点；本切片按选项 A 不建设锚点/中心服务/不改变信任架构。门禁的“当前可信宿主/当前可信重确认”是调用方显式传入的合成输入，纯函数无法认证它们，测试里的“当前可信”仅演示判据在输入满足时的行为，不是真实宿主证明。真实部署中由谁、如何提供可信重确认仍开放（DP-03 Architecture Risk 保留）。
- **门禁未接生产运行时。** 仅在测试 harness：原始 `createManagedBackendRuntime` 打开恢复副本时仍会复活旧 grant、旧 seen、旧 pending 候选；有门禁路径由 harness 先判门禁。对于 blocked 门禁，测试只断言其 `decision='blocked'/admission='closed'/delivery='closed'` 并确认测试流程在打开恢复副本前结束（blocked 时测试未调用 `open`）；随后比对的恢复副本文件哈希不变只说明本测试没有打开/触碰这些文件，是“未执行打开”的旁证，**不构成“强制不打开”的独立编排、隔离或权限边界证明**。放行后显式调用现有 owner `revoke/grant` 轮换 `auth_generation`，再只暴露新基线。若绕过 harness 直接打开恢复库，风险与原始恢复列一致。没有新增生产 recovery incarnation、没有生产自动检测旧备份/连续性、没有生产交付边界拦截。
- **风险提醒/去重的残余最大。** 有门禁路径只做到“门禁把旧 pending 判为 held、harness 不调用 claim/accept，副本 `attempt_count` 保持 0、无新 due/intent”。原始 REQ-050 owner 在恢复副本内部仍把旧 pending intent 暴露为可投递候选（`candidates` 返回 pending）；本切片未在真实 owner 内实现恢复后投递禁用、`claimed→uncertain` 的实库路径或新 recovery basis 重建。`claimed` 的 `uncertain-no-replay`、`accepted` 的 `history-only` 仅做了纯门禁分类断言，未在真实恢复库上跑 claimed/failed/due 定时触发/tester 持续提醒/撤权后重授权等场景；旧 due 定时器、跨进程并发、已发出未回执的渠道投递均未验证。
- **旧回执历史查询仍可用**：如反例 ② 所述，现有 owner 对当前已重新授权主体仍允许查阅明确标注 gen1 的历史回执；未将其拒绝为不可查。若独立复核认为“旧 receipt/token 在恢复后失效”要求连历史查阅都拒绝或生产端 token 校验，本切片未实现该更严口径，需要另行裁定；但“不作为当前确认重放/不置当前 seen/不触发提醒”已实测。
- **恢复范围只覆盖 R-101 个人已读/授权与 REQ-050 DEP-7 immediate 候选**；未覆盖 delta store、context/evidence 制品批准、guard/window/checkpoint、其他风险 profile、历史/backfill UI、已读之外个人状态（Binding/反馈等）。不证明能恢复丢失历史或丢失 E2/回执——本切片明确把缺失较新证据保持为 unknown，不宣称恢复出来。
- **未测真实环境**：无真实 DSH 宿主接入、无真实企业平台/凭据/私有数据/外网、无真实 Agent 调度或外发提醒；无断电/强杀/崩溃/Windows ACL/文件锁/并发进程/SQLITE_BUSY/FULL/IO 故障/磁盘损坏/WAL 撕裂/迁移失败/未知 schema 版本/长读 WAL/跨进程恢复；未验证真实 Windows 服务/部署/回滚流程。只验证了单个进程内 runtime 正常 `close()` 后复制到隔离目录的合成恢复。
- **DP-03 原义务仍未证清单**（KERNELS §14）：合规实际驱动/版本/离线安装/BigInt 全量矩阵；完整 DDL/复合外键/版本/成员与 authority oracle；kill 前后、receipt unknown/window 回收；SQLITE_BUSY/FULL/IO；迁移失败/未知版本；WAL 备份全矩阵；旧备份对控制状态/水位/更多个人状态的完整回滚；重启复验；事实/水位/回执全有或全无；真实生产驱动与抗回滚。因此 **Issue #71 不应被宣称全部通过，DP-03 不应被宣称完成**；本 hardening 交付仍只是选项 A 的有界合成验证切片、保守门禁判据与报告（**不证明抗回滚、不是生产恢复方案、门禁只在 harness 未接生产**），仅等待 lead 对硬化候选确认；若后续要求生产接线/真实锚点，则属于范围外，需新授权/新任务。
- 用量：模型/令牌/预算用量在本会话不可得，**Unknown**。结束时区与时间见交付回执（Asia/Singapore / SGT）。
