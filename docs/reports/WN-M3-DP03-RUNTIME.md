# WorkNerve #71 后续 · DP-03 recovery-aware 受管运行时强制执行与旧提醒投递禁用 · 实施与验证报告

> 结论先行：本切片把选项 A 的合成恢复门禁从 tests harness 推进到**生产策略模块 + 显式启用的 recovery-aware 受管运行时 + R-101/REQ-050 owner 持久恢复 fence**。实测关闭了上一轮最大残余“门禁仅 harness，原始 owner 在恢复副本仍可投递旧 pending/claimed”：在 recovery-aware 模式下，blocked/fresh-baseline-only 都由 SQLite 持久化，旧 pending/claimed/scheduled 提醒与旧确认持久取消/隔离并拒绝 claim/accept/投影为当前候选，**旧提醒行与旧确认不因重启复活**；旧 accepted 仅 history-only；新显式业务事件在新 basis 可正常产生并接受新提醒。**第一轮独立复核整改后采用更保守方案 A：每次 recovery-aware 重启一律持久 blocked，旧 fresh 重确认/授权不自动重建，必须宿主再次显式合法 `admit` 才能进入 fresh-baseline-only；fresh 中的显式撤权立即生效并持久撤回重确认，直接 `grant` 被禁用，旧长寿命 facade 以 incarnation epoch 立即 fence。** 这不是抗回滚证明、不是真正生产恢复方案、不认证当前可信输入、不接真实宿主/企业/外发；DP-03 Architecture Risk 保留，不宣称 #71 全量或 DP-03 完成，不签独立 PASS。

> **后续硬化（PR #100 之后）**：O1 撤空降级、recovery-marked 库拒绝 legacy opt-out 绕过、最小合成故障矩阵见 [WN-M3-DP03-HARDENING.md](WN-M3-DP03-HARDENING.md)。本报告保留为运行时集成与 F1/F2 整改记录。

## 任务、授权、基准与状态

- 任务：`WN-M3-DP03-RESTORE` / [#71](https://github.com/LordVenatagon/dsh-worknerve/issues/71)；维护者 D1=选项 A（#2 comment `7733292129`）：保守 fail-closed 合成恢复门禁；不先建独立可信锚点/中心服务/不改信任架构；不证明抗回滚、不提供真正生产恢复方案；DP-03 Architecture Risk 保留。维护者 2026-12-15“没有完成的点正常推进 彻底完成并验证完了就合并到 main”要求继续推进此残余。
- 执行身份：协调者 `lead` 委派的单一实施写入者 `restore-gate-implementer`（沿用同一实施角色/任务）。未派生 Agent/子 Agent，未 push、未改 GitHub、未动其他工作区/分支、未接真实企业/凭据/外网/真实宿主/发布/M4。仅公开合成数据、Windows OS 临时目录 SQLite/WAL。
- 隔离工作区：`D:\itemPerson\dsh-worknerve-wt\m3-dp03-runtime`；分支 `codex/m3-dp03-runtime`；base `main = 2f915462a7324b2eee29fc3bcfbb1b38db1e9c7d`（含 PR #97/#98/#99 硬化，工作区 clean）。
- 分步本地提交：
  - `cd52f92608a9045cdda60bbac93b351dd8458ec8` — `feat(m3): enforce recovery-aware runtime fence and owner reminder disposition (#71)`：生产恢复门禁、recovery-aware runtime/API、R-101 与 REQ-050 owner 持久 fence、公共导出/架构白名单、README、集成测试。
  - `4739cfd1c9e342ec60a575d24f65a2df071b2401` — `fix(m3): require explicit re-admission on recovery restart and fence stale facades (#71 F1/F2)`：第一轮独立复核整改；方案 A 重启一律 blocked、撤权撤回持久重确认、禁用 recovery 模式直接 grant、长寿命 facade epoch fence、新增 F1/F2 反例回归与 README 更新。
  - 本报告文档提交（最终 HEAD 见交付回执）。
- 状态：**第一轮复核 NEEDS_REVISION（F1 Blocker + F2）整改候选，review-ready，等待 lead 更新评审工作区并交独立复核**。实施者不自审、不签发 PASS。

## 变更清单（14 文件：生产/测试/README 12 + 报告 2；整改提交另改其中 4 个）

1. **生产策略唯一实现**：`packages/worknerve/src/kernels/data/recovery-gate.ts`（新增）。承载 `evaluateRecoveryGate` / `admitAtGate` / `RECOVERY_GATE_VERSION` 的现有语义：当前可信来源连续性、conflicting/contradictions、scope 非空（含纯空白拒绝）、伪造/非 fresh/从备份派生重确认拒绝、自证/缺失无合法重确认时 blocked、`broken` 恒 blocked、合法当前重确认且 `continuity` 非 broken 仅 `fresh-baseline-only`/`recoveryClaim='unverified'`/`delivery='closed'`/`realtime=false`、旧 handle/receipt/token 作废、缺失较新证据 unknown，pending/claimed/accepted 不自动重发。纯函数无法认证调用方传入的“当前可信”输入。
2. `packages/worknerve/src/composition/index.ts`：新增 `ManagedRecoveryOptions` / `ManagedRuntimeOptions.recovery`、受管运行时持久 blocked/fresh 状态机、`runtime.recovery().state()/admit(input)`、各入口 recovery 准入/fail-closed 包装、view/observe/Snapshot/Delta 准入守卫；**方案 A：每次 recovery-aware `start()` 一律提交 blocked/unknown 新 incarnation 并执行 fence，不读取/不重建旧 fresh 重确认**；长寿命 `r101()/req050()/risk()/r101Source/r101View` 捕获 creation incarnation，`recoveryFacadeAlive(incarnation)` 检查使旧 facade 在任一后续 admit（含 blocked）立即全部 unavailable；fresh 中 `r101().revoke` / `req050().revoke` 完成后调用 R-101 `withdrawRecoveryScope` 同步撤回持久重确认并更新闭包状态；recovery 模式下 `r101().grant` 与 `req050().grant` 恒 unavailable。`assemble`/旧 legacy 路径未改语义。
3. `packages/worknerve/src/infrastructure/r101-store.ts`：加法 `recovery_state` 表与 `recoveryState()` / `commitRecoveryDecision(decision)` / `withdrawRecoveryScope(subject, scope)`。事务内持久化决策、递增 recovery incarnation、撤销/轮换旧 R-101 授权代次、撤销全部旧 personal handles、只为当前重确认 scope=`R-101` 的主体发新授权；`withdrawRecoveryScope` 从 `reconfirmations_json` 与 `gate_json.reconfirmedBaselines` 移除被显式撤权的 subject/scope（gate_json 仅审计记录，授权以 owner grants + reconfirmations_json + runtime state 为准）；旧 seen/receipt 行保留历史但新代次不可见。
4. `packages/worknerve/src/infrastructure/req050-risk.ts`：`seedRiskSchema` 加法 `recovery_fence` / `recovery_fenced_intent` 表；新增 `fenceRiskForRecovery(database, atIso)`；risk owner 投影过滤已 fence 旧 intent、`claim`/`accept` 对已 fence intent 返回 `conflict`（`recovery-held-unknown-no-auto-resend` / `recovery-uncertain-no-replay` / `recovery-history-only`）；`history()` 保持原始可读。既有 evaluate/claim/accept/revoke/continuity-uncertain 逻辑未改。
5. `packages/worknerve/src/infrastructure/req050-store.ts`：`applyRecoveryFence(request)` 事务：持久化 `recovery_fence` 行、调用 `fenceRiskForRecovery`、清空旧 `source_grant`、把 requirements/deployments 两分区各推进到新 `authorization_generation` 与新 access epoch/cursor/unknown coverage、只为当前重确认 scope=`REQ-050` 的主体写入两源新 grant。
6. `packages/worknerve/src/index.ts`、`packages/dsh-plugin/src/backend/index.ts`：加法导出 `evaluateRecoveryGate`、`admitAtGate`、`RECOVERY_GATE_VERSION`（core 另导出 `ManagedRecoveryOptions` 类型）；`@worknerve/dsh-plugin/backend` 可用生产策略做一致性断言。
7. `scripts/check-architecture.mjs`：在既有核心公共导出 allow-list 显式加入上述三个运行时导出与 `ManagedRecoveryOptions` 类型；未放宽其他架构/包边界/运行时/依赖检查。
8. `packages/worknerve/README.md`、`packages/dsh-plugin/README.md`：记录显式 opt-in API、状态机、fence 语义、旧调用兼容和非抗回滚边界；整改后明确“每次 recovery-aware start/restart 一律 blocked 须重新显式 admit”、显式撤权撤回持久重确认、直接 grant 禁用及旧 facade epoch fence。
9. `tests/harness/recovery-lab/recovery-gate.mjs`：删除 harness 内重复实现，改为 re-export `../../../packages/worknerve/src/kernels/data/recovery-gate.ts` 的唯一生产实现；既有 #98 硬化测试（含 M8/M10）继续通过。
10. `tests/integration/dp03-runtime-recovery.test.mjs`（新增；整改后 **6 个 `node:test` 用例**）：真实受管 runtime + R-101/REQ-050/risk owner + 临时 SQLite/WAL 的端到端正反例与变异证据；新增 F1 撤权持久/重启 blocked/新 admit 才恢复、F2 旧 facade epoch fence 两个回归。
11. `docs/reports/WN-M3-DP03-RUNTIME.md`（新增，本报告）与 `docs/reports/WN-M3-DP03-RESTORE.md`（增加后续运行时集成链接）：报告口径按第一轮复核 F1/F2 与文档 findings 修正。

## 公共 API、状态机与准入语义

### 显式启用（向后兼容）

```js
const runtime = createManagedBackendRuntime({
  r101DatabasePath, req050DatabasePath,       // recovery-aware 模式两者必需
  recovery: { mode: 'fail-closed' }            // 唯一受支持模式；缺省 = 旧 legacy 行为
});
await runtime.start();                         // 每次 recovery-aware start/restart 一律持久 blocked 新 incarnation
runtime.recovery().state();                    // 当前持久状态快照
runtime.recovery().admit(gateInput);           // 生产 evaluateRecoveryGate(input) + 持久 fence + owner 执行
```

- 未传 `recovery`：旧调用路径与行为完全保持；`runtime.recovery()` 仍存在但 `enabled:false`，`state()` 返回 `{enabled:false,status:'legacy',delivery:'legacy',realtime:true}`，`admit()` 返回 `{status:'unavailable',reason:'recovery-not-enabled'}`。既有 392 例保持通过（完整集成现 398 通过）。
- 传 `recovery:{mode:'fail-closed'}` 但缺任一数据库路径或非法 mode：`start()` 返回 `unavailable`（不打开 facade）。
- `recovery().state()`：`{enabled:true,status:'blocked'|'fresh-baseline-only'|'unavailable', recoveryIncarnation/incarnation, continuity:'verified'|'unknown'|'broken', recoveryClaim:'unverified', admission:'closed'|'fresh-baseline-only', delivery:'closed', realtime:false, reconfirmations:[{subject,scope}], gateVersion, updatedAt}`。本切片从不输出 `recoveryClaim:'verified'`，不宣称恢复成功。
- `recovery().admit(input)`：同步调用生产 `evaluateRecoveryGate(input)`；把 `decision` 映射为 `blocked` 或 `fresh-baseline-only`，将 `continuity`、canonical `reconfirmations`（仅 `fresh-baseline-only` 时取 `gate.reconfirmedBaselines` 的 subject/scope）、完整 gate JSON 持久化，递增 recovery incarnation，并执行 owner fence。返回冻结对象 `{...gate, runtime: recoverySummary()}`。未启用/未启动/不可用返回 `{status:'unavailable',...}`；fence 失败返回 `unavailable` 并把运行时留在 fail-closed/不可用状态。
- **方案 A（第一轮复核 F1 整改）**：每次 recovery-aware `start()`（首次或 close 后重开）都只读取旧 `incarnation` 以继续递增，**一律持久写入 `status='blocked', continuity='unknown', reconfirmations=[], delivery='closed'` 的新 recovery incarnation**，并调用 owner fence：R-101 撤销全部当前 grant/旧 personal handles、REQ-050 清空全部 source_grant 并取消旧提醒/旧 due。上一轮 fresh 的 reconfirmations/grants 不会被自动重建，旧 fresh handle/receipt 不会自动恢复；必须宿主再次显式调用 `recovery().admit(input)` 且获得合法 `fresh-baseline-only` 才重新开放。每次 `admit`（含 blocked 结果）也开启新 incarnation 并立即作废所有旧 view/handle/观察者/长寿命 facade。

### blocked / conflicting / 不可信证据

- 首次启动、**每次重开恢复副本**、`continuity:'broken'`、`evidenceSource:'conflicting'`、`contradictions`、自证/缺失来源无合法当前重确认、伪造/非 fresh/来源或 authority 不匹配/空或纯空白 subject/scope 的重确认、无重确认：均持久 `blocked`、`admission:'closed'`、`delivery:'closed'`、`realtime:false`、`recoveryClaim:'unverified'`。
- blocked 期间新调用的 fail closed 入口（实测）：`openView(subject).query(...)`、`observe(...)`/`observeDelta(...)`（立即 `onClosed` reason=`unavailable`，handle `active()===false`）、Snapshot/Delta 路径、`r101()` 的 `read/applyReschedule/applyReadUnit/capture/applyEvaluation/applyDelta/deltaState/revoke/grant/markSeen/seenReceipt/snapshotHead`、`req050()` 的 `applyRequirementReadUnit/applyDeploymentReadUnit/checkpoint/receipt/notifications/revoke/grant`、`req050().risk()` 的 `evaluate/projection/due/candidates/history/claim/accept/setConnectivity`、新 `r101Source/r101View`（undefined）、`r101Perception/req050Perception`（unavailable）、`delta()` 全部方法（unavailable）。`delta()` 在 recovery-aware 模式（blocked 与 fresh 均）保守关闭，不开放未纳入重确认 scope 的 Delta 流。
- **长寿命 facade epoch（第一轮复核 F2 整改）**：fresh 时由 `runtime.r101()`、`runtime.req050()`、`runtime.req050().risk()`、`runtime.r101Source()`、`runtime.r101View()` 返回并在调用方保存的对象，均捕获创建时的 recovery incarnation。任一后续 `admit`（尤其 blocked/broken/conflicting）推进 incarnation 后，这些**已捕获的旧 facade** 的每个方法（包括 `snapshotHead`、`revoke`、`grant`、`read`、`markSeen`、`applyReschedule`、`capture`、`deltaState`、`checkpoint`、`receipt`、`notifications`、`apply*ReadUnit`、risk 全方法尤其 `setConnectivity`）立即返回 `unavailable`，不读取、不写入；`risk_source_state` 等持久表与调用前快照 `deepEqual`。已有 view/观察者同样在 admission 后 `query` → `unavailable`。

### fresh-baseline-only（合法当前可信重确认 + continuity 非 broken，含 unknown）

- `decision='fresh-baseline-only'`、`continuity:'unknown'` 时仍 `recoveryClaim:'unverified'`、`admission:'fresh-baseline-only'`、`delivery:'closed'`、`realtime:false`。
- 仅 `gate.reconfirmedBaselines` 中明确 subject+scope 生效：R-101 只对 scope=`R-101` 的主体发新授权（新 `auth_generation`），REQ-050 两源新 grant 只对 scope=`REQ-050` 的主体发放。未重确认主体（如 B）、未重确认 scope（如只重确认 A/R-101 时的 REQ-050 risk/checkpoint/grant）均 `unavailable`。**recovery-aware 模式下 `r101().grant` 与 `req050().grant` 恒返回 `unavailable`**：授权只能来自显式 `admit(input)` 的当前重确认；因此 fresh 中显式 `revoke` 后不能靠直接 `grant` 恢复。
- **显式撤权持久语义（第一轮复核 F1 整改）**：fresh 中 `r101().revoke(subject)` 立即使该 subject 的 R-101 grant 移除/代次推进/handle 撤销，并从持久 `recovery_state.reconfirmations_json`（及审计 `gate_json.reconfirmedBaselines`）撤回 `subject/R-101`；`req050().revoke({subject,source})` 立即撤销该源并（只要曾重确认 `REQ-050`）从持久重确认撤回 `subject/REQ-050`，该 subject 的 REQ-050 checkpoint/risk/read 全部 `unavailable`（即使另一源 raw grant 尚在也不授权 scope）。`recovery().state().reconfirmations` 与 SQLite 行同步收窄。再次显式 `admit(input)` 时**只有该新输入中当前可信重确认包含的 subject/scope 才开放**；被撤权且未重新包含者保持关闭。重启走方案 A 一律 blocked 并清空全部 grants/reconfirmations，无旧授权复活。
- R-101 旧 view token/handle 在新 fresh 代次 `stale-handle`；旧已读确认不继承，新 fresh 基线 `seen=false, seenCount=0`；旧命令配新 handle `conflict`；旧回执仅可按旧代次历史查阅（返回旧代次原回执，**不**置当前 seen、不触发提醒）；新显式 `markSeen` 在新代次成功并生成新 `receiptId`。**再次 close/reopen 一律 blocked；必须再次显式合法 admit 才会进入新 fresh incarnation**；届时上一 incarnation 与新 admit 前的确认均只是历史，fresh 基线重新 unseen、旧 fresh handle `stale-handle`、需再次显式确认。
- 新 recovery basis 下 `openView`/Snapshot/observe 等每次校验 opened incarnation、当前 fresh 状态与 request 的 `requirementId` scope；观察者由底层 current 谓词在状态变化时立即停止交付。

## 持久化 schema 与旧提醒处置（owner 级）

全部为加法 `CREATE TABLE IF NOT EXISTS`/`STRICT`，在现有 owner `seed`/`seedRiskSchema` 打开数据库时创建；已有/恢复的旧数据库打开即补空表，无破坏性迁移、无列重定义。旧 legacy 调用也会创建这些空表但不读取/执行恢复语义（已用 legacy 测试确认行为不变）。

- **R-101 DB `recovery_state`**（单行 `id=1`）：`status`（`blocked|fresh-baseline-only`）、`incarnation>=1`、`continuity`（`verified|unknown|broken`）、`delivery='closed'`、`reconfirmations_json`、`gate_json`、`updated_at`。方案 A 下每次 recovery-aware start 以 blocked/unknown/`[]`/新 incarnation 覆盖该行；fresh 中显式撤权调用 `withdrawRecoveryScope` 同步收窄 `reconfirmations_json` 与 `gate_json.reconfirmedBaselines`（`gate_json` 只是 admission 审计快照，不作为自动重建授权依据）。
- **REQ-050 DB `recovery_fence`**（单行 `id=1`）：`status`、`recovery_incarnation>=1`、`continuity`、`delivery='closed'`、`gate_json`、`updated_at`。
- **REQ-050 DB `recovery_fenced_intent`**：`intent_key` 主键、`subject`、`prior_status`（`pending|claimed|accepted`）、`disposition`（`held-unknown-no-auto-resend|uncertain-no-replay|history-only`）、`cancel_reason`、`fenced_at`。
- `fenceRiskForRecovery(database, atIso)` 在每次 recovery-aware start/admit 的 REQ-050 事务中执行：
  - 旧 `pending` → `status='cancelled'`, `cancel_reason='recovery-pending-no-auto-resend'`, disposition `held-unknown-no-auto-resend`；
  - 旧 `claimed` → `status='cancelled'`, `cancel_reason='recovery-claimed-uncertain-no-replay'`, disposition `uncertain-no-replay`（`attempt_count` 保留，不重置、不重发）；
  - 旧 `scheduled` due → `state='cancelled'`, `cancel_reason='recovery-delivery-closed'`；旧 `fired` due 保持 fired 历史；
  - 旧 `accepted` → 行保持 `status='accepted'`（`attempt_count/accepted_at` 不变），记录 disposition `history-only`；
  - 被 fence 的 intent 永不满足 evaluator 的 `cancel_reason='continuity-uncertain'` 重激活条件，因此重连/重新评估不会复活旧提醒；每次 recovery incarnation 重新 fence 当时仍 open/accepted 的提醒，属于保守恢复语义。
- **直接调用 `runtime.req050().risk()`（原 owner facade）实测**：`candidates` 为空；`projection.notificationCandidates=[]` 且 fenced 旧 intent 不再作为当前 `attention.intent`；`history()` 仍返回原始 canceled/accepted 行；`claim/accept` 对 fenced 旧 intent 返回 `{status:'conflict', state:'recovery-<disposition>'}`；无自动 claim/accept、`attempt_count` 不因拒绝而增加。关闭并重新打开 recovery-aware runtime 后，同一 owner 代码仍从 SQLite 持久 canceled 行/`recovery_fenced_intent` 判定：旧 pending/claimed 不成为候选、旧 accepted 仍被 claim/accept 拒绝（判定读取持久表，而非仅靠运行时内存开关）。
- **新显式业务事件/后续评估可正常工作**：REQ-050 两分区在 fence 时推进新 generation/新 basis（`coverage='unknown'`），新授权 read unit 提交后 coverage `partial`；新显式事件/评估产生的新 intent 不在 `recovery_fenced_intent` 中，正常出现在 `candidates`/projection，可被显式 `accept`；同一旧 episode 的旧 pending/claimed/accepted 不被自动重发（若需新提醒，由新 episode/新意图键在后续评估产生）。
- 说明：`due()` 为与现有 #67 历史语义一致，返回旧 due 记录但 `state='cancelled', cancelReason='recovery-delivery-closed'`（非 scheduled/可执行）；旧 scheduled `dueToken` 再提交给 `evaluate` 返回 `{status:'stale-due',reason:'recovery-delivery-closed'}`。`history()`/旧回执历史查阅保持可读，不等同当前实时或当前确认。

## 实测证据（Windows OS 临时目录，公开合成数据）

环境：Windows `win32`、Node `v26.15.0`、`node:sqlite` SQLite `3.54.1`（与上一轮一致）；`openR101Store/openReq050Store` 仍强制 WAL/FULL/外键。临时根 `<os tmp>\worknerve-dp03-runtime-*`，每用例清理。合成数据仅为 R-101 E1/E2、主体 A/B/T、DEP-7 风险等公开 fixture。

新测试由同一 live runtime 生成 4 份一致 `VACUUM INTO` 备份（WAL 活跃时一致快照），随后恢复为隔离副本：
- `backup-pending`：A 已读 E1；DEP-7 immediate 候选 A `pending`；T 已授权但未评估。
- `backup-scheduled`：再评估 T@10:00 → T sustained due `scheduled`（dueToken 保存）。
- `backup-claimed`：再评估 T@10:30 成熟 → T intent `pending`，显式 `claim` → `claimed, attempt_count=1`；A 仍 `pending`。
- `backup-accepted`：显式 `accept` T 的 claimed intent → `accepted`；A 仍 `pending`。

实测用例与结果：

1. **生产策略唯一实现**：harness `RECOVERY_GATE_VERSION` 与 backend 相同；harness `evaluateRecoveryGate`/`admitAtGate` 对 blocked/fresh 输入与 backend 导出 `deepEqual`，旧 `dp03-restore.test.mjs`（含 M8/M10）通过。`@worknerve/dsh-plugin/backend` 与 `@worknerve/core/structure` 确实导出生产策略。
2. **主恢复路径（基于 `backup-claimed`）**：
   - Legacy 对照（不带 recovery）：`recovery().enabled=false`、`state` 为 `legacy`、`admit` unavailable；旧副本仍可重放旧 seen 回执，`risk.candidates(A)` 返回 `pending`、`risk.candidates(T)` 返回 `claimed`——证明 opt-out 遗留路径风险仍在，恢复保护必须显式启用。
   - Recovery-aware 首次启动：`state={status:'blocked', admission:'closed', delivery:'closed', realtime:false, recoveryClaim:'unverified', continuity:'unknown', recoveryIncarnation:1}`。全部读写/视图/observe/observeDelta/Delta/risk 方法均为 `unavailable`，旧观察拒绝 `closed.reason='unavailable'`。落盘 `recovery_state=['blocked',1,'unknown','closed']`；R-101 `grant=[]`、未撤销 handles=0；REQ-050 `source_grant=[]`；`recovery_fence=['blocked',1,'closed']`；`risk_intent`：A `cancelled, attempt_count=0, cancel_reason=recovery-pending-no-auto-resend`，T `cancelled, attempt_count=1, cancel_reason=recovery-claimed-uncertain-no-replay`；`recovery_fenced_intent` 两行 disposition 分别 held-unknown-no-auto-resend / uncertain-no-replay。
   - 关闭重开：仍 `blocked`, incarnation=2；grant 仍空；risk_intent 仍 canceled/recovery-*；所有入口仍 unavailable。
   - `admit` with `continuity:'broken'` + 看似合法重确认 → `blocked/broken`；`evidenceSource:'integrity-check'` 自证无重确认 → `blocked/unknown`；纯空白 scope 重确认 → `blocked/admission closed`；runtime 均保持 blocked。
   - 合法当前可信重确认（A/R-101、A/REQ-050、T/REQ-050）+ `current-trusted-host`/`continuity:'unknown'` → `decision=fresh-baseline-only`, `continuity=unknown`, `recoveryClaim=unverified`, `admission=fresh-baseline-only`, `delivery=closed`, `realtime=false`; runtime incarnation=6，reconfirmations 精确三项。
   - Fresh baseline：A view `status ok, authGeneration>1`，仅 E1、`seen=false, seenCount=0, unseenCount=1`；旧 handle+旧命令 `stale-handle`；旧命令+新 handle `conflict`；旧回执历史查询 `ok, authGeneration=1` 但 fresh view 仍 `seen=false`；新命令 `seen-e1-fresh-incarnation` → `ok, replayed:false, authGeneration>1`，新 receiptId≠旧，视图 seen=true/seenAt=`2026-12-16T01:10:00.000Z`。
   - 未重确认 B：observations/risk unavailable，`r101().grant('B')`/`req050().grant(B/C)` unavailable；B 无新 grant。
   - Risk owner 直接调用（fresh 已授权 A/T）：`candidates(A/T)=ok,[]`；`history(A)` 原 A intent canceled `recovery-pending-no-auto-resend`, attemptCount 0；`history(T)` 原 T intent canceled `recovery-claimed-uncertain-no-replay`, attemptCount 1；`due(T)` 无 scheduled；`projection(A/T)` candidates=[] 且 risks 的 `attention.intent===null`（旧提醒不呈当前关注）；`claim/accept` 旧 A → `conflict,state:'recovery-held-unknown-no-auto-resend'`，旧 T → `conflict,state:'recovery-uncertain-no-replay'`；DB `attempt_count` 保持 0/1，无自动投递。
   - **方案 A 重开（F1 整改验证）**：关闭重开进入 incarnation=7 时**一律 blocked/unknown**，`reconfirmations=[]`，SQLite `recovery_state=['blocked',7,'[]']`、R-101 grant=[]、REQ-050 source_grant=[]；A observations 与 risk 均 unavailable（旧 fresh 重确认不再自动重建）。随后显式新 `admit(FULL)` → fresh incarnation=8，旧 fresh handle/命令 `stale-handle`；新基线 `seen=false` 且 `authGeneration` 再增长；risk 旧 A/T 仍无候选、T 旧 intent 仍 canceled。
   - 再 `admit` `evidenceSource:'conflicting'`+合法重确认 → `blocked/broken` incarnation=9；已存在 fresh view 句柄立即 `unavailable`；旧命令/新命令/new facade unavailable；关闭重开按方案 A 进入 blocked/unknown incarnation=10，R-101/REQ-050 grant 均空、reconfirmations=[]。
3. **scope 边界 / scheduled / accepted（基于 pending、scheduled、accepted 备份）**：
   - 只重确认 A/R-101：A observations fresh `ok`（代次从 1 经 blocked start 与 fresh admit 轮换到 3），但 A 的 risk query、risk projection/candidates/history、req050Perception、REQ-050 checkpoint/grant 全 unavailable；T 完全未重确认，observations/risk unavailable。再以新重确认集合 `[A/R-101, A/REQ-050]` 准入（incarnation=3）后 A risk history 可读、旧 A pending 已 canceled recovery reason、candidates A=[]、未重确认 T 的 risk 仍 unavailable——证明 scope 不因旧备份 grant 或先前 R-101 重确认而自动扩大。
   - `backup-scheduled`：启动 blocked 即持久取消 T 的 `scheduled` due；fresh 后 `due(T).dues=[{dueToken:原scheduledDueToken,state:'cancelled',cancelReason:'recovery-delivery-closed'}]`；`candidates(T)=ok,[]`；用旧 `dueToken` 调 `evaluate` 返回 `{status:'stale-due',reason:'recovery-delivery-closed'}`；DB `risk_due` 行 `['cancelled','recovery-delivery-closed']`。
   - `backup-accepted`：fresh 后 `history(T)` 返回 T intent `status='accepted', attemptCount=1, cancelReason=null`；`candidates(T)=[]`；projection candidates=[] 且旧 accepted `attention.intent===null`；`accept`/`claim` 旧 accepted 均 `conflict,state:'recovery-history-only'`；DB `risk_intent` 仍 `accepted, attempt_count=1, accepted_at='2026-12-15T02:30:00.000Z'`；`recovery_fenced_intent` 记录 A held、T history-only。
4. **新 basis 新业务/评估**（基于 `backup-pending`）：fresh 后 T deployments checkpoint `generation>1, coverage='unknown', cursor='...:g<N>'`；以 T/REQ-050 新 generation/cursor 提交真实 `applyDeploymentReadUnit`（fixture `retryFailedRead`）→ `status ok`，checkpoint 新 coverage `partial`；再显式 `risk.evaluate({subject:'T', evaluatedAt:11:00})` → `ok`, `newCandidates[0]` 为新 `pending`, trigger `sustained`, target DEP-7；`candidates(T)` 返回该新候选，`candidates(A)` 仍空且旧 A pending 仍 canceled recovery reason；显式 `accept` 新 T 候选 → `ok, accepted`；旧 A 候选 `accept` 仍 `conflict, recovery-held-unknown-no-auto-resend`。证明旧提醒被禁用但不是整个风险系统永久禁死。
5. **F1 专项回归（`DP-03 F1 regression`，基于 `backup-claimed`，真实 SQLite/WAL）**：
   - blocked inc1 → `admit(FULL)` fresh inc2；A observations `ok, authGeneration=3`，T deployments checkpoint `ok`；A 在新代次显式 `markSeen('seen-before-revoke')` → `ok` 捕获旧 fresh handle/回执。
   - 显式 `r101().revoke('A')` → `{status:'ok'}`，`req050().revoke({subject:'T',source:'deployments'})` → `{status:'ok'}`。立即可见：A observations/read/markSeen 均 `unavailable`；`r101().grant('A')` unavailable 且 A 仍 unavailable；`req050().grant(T,deployments)` unavailable；T deployments/requirements checkpoint、risk history/candidates/openView risk 均 `unavailable`（scope 撤回覆盖剩余 raw requirement grant）。
   - `recovery().state().status='fresh-baseline-only', recoveryIncarnation=2, reconfirmations=[['A','REQ-050']]`；SQLite `recovery_state` 行为 `fresh-baseline-only` + `reconfirmations_json=[{"subject":"A","scope":"REQ-050"}]`；R-101 grant=[]；REQ-050 原始 `source_grant` join 角色为 `[['A','deployments'],['A','requirements'],['T','requirements']]`（T deployments 已删；T 仅剩单源 raw grant 不构成 REQ-050 scope 授权，runtime facade/risk 均拒绝）。A 的 REQ-050 历史仍可读且旧 pending 仍 canceled、候选空。
   - close→同 recovery-aware 重开：**blocked/unknown incarnation=3**，`recovery_state=[['blocked',3,'[]']]`，R-101 grant=[]、REQ-050 source_grant=[]；A/T observations、read、markSeen、checkpoint、risk 均 unavailable（撤权主体没有因重启/旧 state 自动恢复）。
   - 新显式 `admit` 仅含 `[A/REQ-050]` → fresh inc4，`reconfirmations=[['A','REQ-050']]`：A R-101 observations 仍 unavailable；T deployments/requirements checkpoint 与 T risk history 仍 unavailable；A risk history `ok`（仅该 scope 重新开放）。
   - 再次新显式 `admit` 仅含 `[A/R-101]` → fresh inc5，`reconfirmations=[['A','R-101']]`：A observations `ok`，新 `authGeneration > 3`，E1 `seen=false, seenCount=0`（撤权前确认不继承）；旧 fresh handle+旧命令 `stale-handle`，旧命令+新 handle `conflict`；`seenReceipt('seen-before-revoke')` 返回旧代次历史回执（`authGeneration=3`）但 fresh view 仍 `seen=false`；T 未包含仍 checkpoint/risk unavailable；SQLite `risk_intent` 仍 A canceled/attempt0/recovery-pending-no-auto-resend、T canceled/attempt1/recovery-claimed-uncertain-no-replay。
6. **F2 专项回归（`DP-03 F2 regression`，基于 `backup-claimed`）**：fresh inc2 时捕获 `oldR101=runtime.r101()`、`oldReq=runtime.req050()`、`oldRisk=oldReq.risk()`、`oldSource=runtime.r101Source('A')`、`oldView=runtime.openView('A')`；blocked 前旧 view query、旧 source cut/head、旧 `snapshotHead` 均可读 `ok`（`snapshotHead().status='ok'`）。`admit(evidenceSource:'conflicting', continuity:'verified')` → blocked/broken inc3，reconfirmations=[]，owner fence 后 R-101 grant=[]、REQ-050 source_grant=[]。之后旧对象全部 `unavailable`：旧 view query、旧 source cut/head、`oldR101.snapshotHead/revoke/grant/read/markSeen/seenReceipt/applyReschedule/capture/deltaState`；`oldReq.checkpoint/receipt/notifications/revoke/grant/applyDeploymentReadUnit/applyRequirementReadUnit`；`oldRisk.evaluate/projection/due/candidates/history/claim/accept/setConnectivity`（disconnected 与 connected 两次均 unavailable），`oldReq.risk().setConnectivity` 亦 unavailable；新 facade 的 `snapshotHead/setConnectivity` 同样 unavailable。阻断后与调用旧 facade 前后的持久快照（R-101 grant、REQ-050 source_grant、`risk_source_state`、`risk_intent`、`recovery_state`、`recovery_fence`）`deepEqual`：`risk_source_state` 保持 `connected, changed_at_ms=null, changed_at=null`，旧 `setConnectivity` 未写入，`recovery_state=[blocked,3,broken]`，无任何旧 facade 写入。

## 命令、退出码与变异

| 命令（在 `m3-dp03-runtime` 根目录） | 退出码 | 结果 |
| --- | --- | --- |
| `pnpm typecheck`（整改后） | 0 | `tsc -p tsconfig.json` 无错误 |
| `pnpm build`（整改后） | 0 | contracts/presentation/core/dsh-plugin 4 项目成功；变异后恢复原文重建 `exit=0` |
| `pnpm architecture-check`（整改后） | 0 | `Source graph: 43 modules, 109 declared edges`；36 pass / 0 fail |
| `pnpm test:integration`（整改后最终复跑） | 0 | `tests 398 / pass 398 / fail 0 / skipped 0`，约 27.2 s（既有 392 回归 + 新增 6 例全通过） |
| `node --test tests/integration/dp03-runtime-recovery.test.mjs`（整改后） | 0 | 6 pass / 0 fail（新增 4 原例更新 + F1/F2 回归两例） |
| `node --test tests/integration/dp03-restore.test.mjs` | 0 | 1 pass / 0 fail（旧 harness 测试经生产重导出仍通过） |
| `pnpm test:foundation`（整改后追加） | 0 | `Test Files 2 passed (2) / Tests 18 passed (18)`，约 1.6 s |
| `pnpm test:handover`（整改后追加） | 0 | `tests 8 / pass 8 / fail 0` |
| `pnpm test:governance`（整改后追加） | 0 | `tests 49 / pass 49 / fail 0` |
| 变异 M-F1-START-REUSES-OLD-FRESH-RECONFIRMATIONS：start 在旧 state fresh 时重建旧 fresh reconfirmations（回到第一轮复核 F1 缺陷路径） | 1（预期被捕获） | 新集成测试失败：主恢复路径“重开应 blocked”与 F1 回归（重启自动 fresh）均失败 |
| 变异 M-F1-REVOKE-DOES-NOT-WITHDRAW-RECONFIRMATION：fresh `r101().revoke` 后不调用 `withdrawRecoveryScope` 持久撤回 | 1（预期被捕获） | 新集成测试失败：F1 回归（state/SQLite reconfirmations 仍保留 A/R-101） |
| 变异 M-F1-DIRECT-GRANT-REVIVES-REVOKED-A：fresh `r101().grant` 不再被 recovery 模式禁用（撤权后可直接 grant 恢复） | 1（预期被捕获） | 新集成测试失败：主路径 grant 断言与 F1 回归（`grant('A')` 返回 ok 恢复读取） |
| 变异 M-F2-FACADE-EPOCH-IGNORED：fresh `r101()/req050()` 的 `fenced()` 恒 false（不检查 capture incarnation） | 1（预期被捕获） | 新集成测试失败：F2 回归（旧 `oldR101.snapshotHead/revoke` 等不再 unavailable） |
| 变异 M-RT-BYPASS-RUNTIME-FENCE：`recoveryFresh()` 恒 true（绕过 runtime fence） | 1（预期被捕获） | 新集成测试失败（blocked 入口不再 unavailable/状态断言失败） |
| 变异 M-RT-OWNER-NO-RECOVERY-FENCE：req050-store 删除 `fenceRiskForRecovery(...)` 调用（去掉 owner 恢复投递抑制） | 1（预期被捕获） | 新集成测试失败（恢复副本旧 pending/claimed 候选未被持久取消/仍暴露） |
| 变异 M-RT-RESTART-CLEARS-FENCE：受管 start 不读取持久 R-101 recovery_state（`existing=null`，模拟重启清 incarnation 链） | 1（预期被捕获） | 新集成测试失败（重启 incarnation 不按新持久状态递增） |
| 变异 M-RT-OLD-HANDLE-REVIVES：R-101 recovery fence 不再撤销旧 personal handles、不再轮换旧主体代次（旧句柄/旧代次复活） | 1（预期被捕获） | 新集成测试失败（持久 handle revoked/新代次断言失败） |
| 变异 M-RT-FORGED-SCOPE：生产门禁删除 `isNonEmpty(entry.scope) &&`（伪造空白 scope） | 1（预期被捕获） | 新集成测试失败（runtime `admit` 空白 scope 不再 blocked） |
| `git diff --check` | 0 | 无输出 |

- 变异均在临时改写生产源后 `pnpm build`（集成测试加载构建后 `dist`），运行新集成测试 `exit 1` 确认被捕获，再以 `try/finally` 逐文件恢复原文并重建。整改后 F1/F2 四个变异脚本结束 `RESTORED_OK=True rebuild_exit=0`；上一轮五个变异在整改前同样被捕获并恢复。报告/提交不含任何变异版本。
- 未运行：浏览器 Playwright 用例、真实宿主 `test:host`/`test:host:client`、真实企业/外发、部署/发布。未改浏览器/真实宿主/企业适配代码；已运行回归为完整集成 398 例、foundation 18、handover 8、governance 49、dp03 两个文件 7 例（6+1）、typecheck、architecture-check、build。未执行项不得视为通过。

## 仍未证明 / 残余与诚实边界（重要）

- **不证明抗回滚、不是生产恢复方案、无独立可信锚点/中心服务/信任架构变更。** 仍按维护者 D1 选项 A 只做保守 fail-closed 合成门禁。`evaluateRecoveryGate` 与 `recovery().admit` 的“当前可信宿主/当前可信重确认/continuity”是调用方显式提供的合成输入，生产策略无法认证其真实性；运行时不会自动检测“这是旧备份/恢复发生”，必须由宿主在恢复/启动时显式启用 `recovery:{mode:'fail-closed'}` 并调用 `admit`。真实部署中谁提供可信重确认、如何阻止宿主误用 legacy 或伪造输入仍开放，DP-03 Architecture Risk 保留。
- **Legacy opt-out 路径残余明确存在。** 未传 `recovery` 的原受管 runtime 行为未变（兼容 392 例）；测试直接证明不带 recovery 打开旧副本仍重放旧 seen、暴露旧 pending/claimed 候选。只有显式启用 recovery-aware 模式的受管 runtime 才享有本报告 fence；生产代码不自动把所有人切到该模式。若宿主或直接 `openReq050Store` 绕过 recovery-aware runtime 打开尚未执行 fence 的旧备份，旧提醒仍可能在 legacy 语义下可投递；一旦 recovery-aware start/admit fence 过该副本，持久 canceled/`recovery_fenced_intent` 由 owner 代码直接强制执行。
- **仅进程内单机合成验证。** 未验证真实 DSH 宿主/企业平台/真实凭据/外网/真实 Agent/真实提醒渠道外发；未做跨进程/多实例并发、Windows ACL、断电/强杀/崩溃恢复/WAL 撕裂/SQLITE_BUSY/FULL/IO/磁盘满/迁移失败/未知 schema 版本/长读/大负载。本切片只用正常 `close()`/重开和 OS 临时目录 SQLite；`recovery_state`/`recovery_fence` 持久性在正常关闭重开与真实 SQLite 事务下实测，不做断电持久性承诺。
- **Recovery-aware 语义保守边界（方案 A）**：每次 recovery-aware `start` 一律新 recovery incarnation 持久 blocked 并清空/不重建旧 fresh 授权；每次 `admit` 也是新 incarnation，会重新 rotate R-101 代次并 fence 当时仍 open/accepted 的所有提醒。因此在某一 incarnation 内新产生并接受的提醒，若之后再次以 recovery-aware 模式重启，会成为下一个 incarnation 的 history-only（新的恢复事件按旧提醒处理）；重启后必须宿主再次显式合法 `admit` 才重新开放 fresh baseline。本切片保证的是“旧提醒行/旧确认不复活、旧 fresh 授权不自动重建、撤权不会因重启或直接 grant 被撤销、显式新 admit 仅开放当前重确认 subject+scope”和“同一新 basis 生命周期内新事件可正常提醒”；不承诺新提醒跨 recovery-aware 重启保持可投递，也不承诺无需宿主重新提供当前可信输入的自动恢复。
- **Delta/Context/制品/guard/window 等未接入恢复基线**：recovery-aware 模式下 `delta()` 保守全部 unavailable（即使 fresh 也不开放未纳入重确认 scope 的 Delta）；R-101/REQ-050 之外的 owner/Context 快照/guard/checkpoint/制品批准/窗口恢复未在本切片扩展；R-101 `seenReceipt` 仍按 #70 语义允许当前已授权主体查阅旧代次历史回执（不是当前确认/不置 seen/不触发提醒）；旧 receipt token 仍非生产凭据。未实现真实“制品批准/旧窗口”恢复状态机。
- **风险覆盖仅 DEP-7 合成 immediate/sustained、pending/claimed/scheduled(due)/accepted 状态**；未覆盖其他 profile/target、failed/uncertain intent、tester 持续提醒更复杂路径、真实 scheduler 定时器、真实外发渠道、回填 UI；`due()` 中历史 canceled due 可读但不是 scheduled/可执行，旧 accepted/旧 canceled 仅通过 history 可读。新事件测试用既有 `retryFailedRead` fixture 证明新 basis 可正常产生/接受新 sustained 候选，未穷举所有业务周期。
- **DP-03 原义务仍未证**（KERNELS §14）：合规实际驱动/版本/离线安装/BigInt 全量矩阵；完整 DDL/复合外键/版本/成员/authority oracle；kill 前后、receipt unknown/window 回收；SQLITE_BUSY/FULL/IO；迁移失败/未知版本；WAL 备份全矩阵；旧备份对控制状态/水位/更多个人状态的完整回滚；重启复验全部组合；事实/水位/回执全有或全无；真实生产驱动与抗回滚。故 **不宣称 #71 全部通过或 DP-03 完成**，仅交付可审候选待独立复核。
- 用量：模型/令牌/预算用量 **Unknown**。结束时区：Asia/Singapore（SGT），最终文档提交时间见交付回执。
