# WorkNerve #70 残余 · 个人 R-101 `personal_view_handle` 生命周期有界硬化 · 实施与验证报告

## 任务、授权、基准与候选状态

- 任务：`WN-M3-SEEN-SURFACES` / [#70](https://github.com/LordVenatagon/dsh-worknerve/issues/70) 未完成残余（个人观察 handle GC/上限）；沿用实施角色 `seen-surfaces-implementer`，由 `lead` 在维护者“没有完成的点正常推进 彻底完成并验证完了就合并到 main”指示下派发；remaining-scope-analyst 建议先做 handle GC/上限（保留 seen/receipt/alias 历史，不做 alias TTL/不改重授权策略）。
- 执行边界：单一实施写入会话；未派生 Agent、未调用 GitHub 写接口、未 push/建 PR/合并、未改动其他 worktree/分支或 main。仅使用公开合成数据、临时 SQLite/WAL、本地真实 runtime；未接真实企业/凭据/私有数据、真实 Agent、外发提醒/不可逆投递、真实 DSH 宿主、#10 封存域或冻结 Atlas；未新增依赖、未改锁文件/根配置/CI、未改风险策略/权威设计/冻结资产。
- 工作区：隔离 git worktree `D:\itemPerson\dsh-worknerve-wt\m3-seen-lifecycle`；分支 `codex/m3-seen-lifecycle`。基准 `main` = `ef989de690944af596deba75c58423048c7e877e`（含 #71 最新硬化、#70 R1/R2 整改与既有 408 集成用例）。
- 本地分步提交（均在 base 之上，无 rebase/reset/强推）：
  - `51492a8e219b65c2e95b24617d454c68b934ebaa` `fix(m3): reclaim and cap personal view handles in R-101 owner (#70 lifecycle)`：`packages/worknerve/src/infrastructure/r101-store.ts`。
  - `ce8cbc2c962cefd477692255d4473794a49dc0ad` `test(m3): cover handle GC, per-subject active bound, rollback and recovery lifecycle (#70)`：新增 `tests/integration/seen-lifecycle.test.mjs`（4 个真实临时 SQLite/WAL 集成用例）。
  - 本报告为文档提交；功能/测试 head 为 `ce8cbc2`，候选最终 HEAD 为该报告提交的完整 SHA（见交付回执）。
- 状态：**review-ready / 生命周期硬化候选可审**。以下为实施者自测证据，**不签发独立 PASS、M3 阶段验收或产品验收**；独立复核由未参与实施的新上下文执行。

## 改动文件与范围

- 生产：仅 `packages/worknerve/src/infrastructure/r101-store.ts`（R-101 SQLite owner，`BEGIN IMMEDIATE` 语义保持不变）；未改 `contracts/view.ts` 类型/能力语义、未改 schema 列/表（`personal_view_handle` 表结构不变，无迁移）。
- 测试：新增 `tests/integration/seen-lifecycle.test.mjs`；未改既有测试断言/夹具/fixture；既有 `seen-surfaces.test.mjs`（8 例）及 `dp03-runtime-recovery.test.mjs`、`dp03-restore.test.mjs` 全部原样通过。
- 文档：本报告；并更新 [WN-M3-SEEN-SURFACES.md](WN-M3-SEEN-SURFACES.md) 中“handle 无 TTL/GC”等旧残余表述，指向本生命周期报告。
- 未改：`personal_seen`、`personal_seen_receipt`、`personal_seen_command_alias` 的读写/幂等/冲突/版本绑定/授权代次语义；`grant`/`fact`/`event`/`receipt` 等 canonical 语义；#71 recovery gate/fence/admit 逻辑。

## 有界常量、GC 时机与语义

### 常量（内部资源防护界，不是产品 SLA）

- `export const PERSONAL_VIEW_HANDLE_LIMIT = 64;`（`r101-store.ts`）。这是**每主体当前授权代次活跃 handle 上限**的内部资源防护界，不是产品 SLA、性能承诺或对外契约阈值；报告/测试用独立字面量 `64` 断言。测试/评审可引用该常量名核对。
- 表总行数上界：`个人视图 handle 表只保留当前仍授权主体的当前代次活跃 handle，每主体 ≤ 64`，因此总行数 ≤ `64 × 当前 R-101 授权主体数`；撤权/旧代次/未授权主体的行在自然事务中被回收，不保留 `revoked=1` 或旧代次残留。合成 R-101 切片授权主体集合有限；不设跨主体全局共享上限（避免一个主体的读取挤掉另一主体的最近句柄），亦不宣称真实大主体数下的固定全局常量。**本切片不是按时间过期的 TTL GC**：淘汰依据是每主体读取时按 `rowid` 创建顺序（最旧先）的容量淘汰，以及撤权/重授权/恢复/重启时的失效清理；活跃句柄不会仅因墙钟时间被淘汰。

### GC 时机（均为 owner 内同一 SQLite 事务；失败整体回滚）

1. **`readPersonal`（授权读取）**：`BEGIN IMMEDIATE` → 校验当前 grant/代次 → 在插入新 handle 前清理失效行（`revoked=1`、`auth_generation` 不等于该主体当前 `personal_subject.auth_generation`、主体无当前 R-101 `grant`）→ 统计该主体当前代次活跃数；若 `active >= 64`，按 `ORDER BY rowid ASC LIMIT (active - 63)` 删除最旧活跃行（含旧库遗留超限时一次裁到 63）→ 插入新 handle → COMMIT。结果该主体当前代次活跃恰 ≤64，最近 64 个（含新）保留；插入失败/异常捕获走 `ROLLBACK`，淘汰不会部分生效。
2. **`markSeen`（显式命令）**：`BEGIN IMMEDIATE` → 校验当前 grant → 清理失效行 → 按现有顺序校验 handle/generation/指纹；被淘汰/撤销/旧代/伪造 handle 因行缺失或不匹配返回 `stale-handle`（零写入）；`seen`/`receipt`/`alias` 幂等/冲突/版本逻辑未改。若主体当前已无 grant，仍在最前面的授权检查返回 `unavailable`（与原先撤权语义一致）。
3. **`revoke(subject)`**：同一事务内删除 grant、递增个人授权代次、`revoked=1` 后立即清理该主体全部 handle 行（及其他失效行）；外部观察与原先一致：撤权期间旧 token 提交 `unavailable`（授权先于 handle 检查）；重授权后旧 token 因行缺失/代次不符返回 `stale-handle`，不会复活。其他主体当前代次活跃 handle 不受影响。
4. **`grant(subject)`**：若为首次授权/撤权重授权，在插入 grant/递增代次后清理旧代次/`revoked=1`/未授权行；已授权主体的幂等 `grant` 不递增代次也不淘汰其当前活跃句柄。旧代次 seen/receipt/alias 历史保留；新代次基线不继承旧 seen（不变）。
5. **恢复 fence（`commitRecoveryDecision`，#71）**：恢复感知启动 blocked/每次 `admit` 在既有 `revokePersonalHandles`/`revokeAllPersonalHandles` 后调用同一清理，删除全部恢复前/旧 incarnation 句柄行；仅 reconfirmed subject/scope 的 fresh grant 生效后，由新 `readPersonal` 签发新句柄并受 64 上限约束。原有 blocked/fresh/re-admit、`withdrawRecoveryScope`、旧 facade fence、风险 fence、recovery_state 语义均未改。
6. **重启/打开（`seed`，每次连接打开执行）**：在现有 seed 事务内清理 `revoked=1`/旧代次/未授权行，并按主体把遗留超限的当前代次活跃行裁到最新 64（保留 `rowid` 最大者）；不改 seen/receipt/alias。重复 `close`/`open` 后表行立即有界，旧 token 缺失仍为 `stale-handle`。

### 旧 token 缺失语义与 `seenReceipt`

- 对缺失 handle 的 `markSeen`：在主体当前仍获授权时，无论该 handle 是被淘汰、撤权/重授权清理、跨主体还是伪造，均返回 `{status:'stale-handle'}`；事务回滚，不新增/删除任何 `personal_seen`/`personal_seen_receipt`/`personal_seen_command_alias`/canonical 行，不泄露内部原因。主体当前未授权时返回 `unavailable`（与首版授权优先一致）。
- `seenReceipt({subject, command})` 没有 handle 参数，按 command 查持久回执；只要主体当前仍获准，主命令或 `already-seen` 别名命令仍返回原确认回执（历史可读），不因句柄淘汰丢失；这不是“用旧句柄提交”，不改变当前 seen 状态，不产生新确认。撤权后仍 `unavailable`。
- 句柄 GC **只操作 `personal_view_handle`**；`personal_seen`、`personal_seen_receipt`、`personal_seen_command_alias`、`grant`（除既有 revoke/恢复策略主动删除/恢复外）、`fact`/`event`/`receipt` 历史不被清理逻辑删除；已确认回执/别名查询与版本历史保持原语义。

## 新增测试与实跑证据（实施者自测）

测试文件：`tests/integration/seen-lifecycle.test.mjs`；真实受管 runtime 打开临时 SQLite/WAL 的 R-101 + REQ-050 owner；独立字面预期写在断言中。4 例全部 PASS（见下命令）。

| 用例 | 操作与观察（实跑） |
| --- | --- |
| **SEEN-LIFECYCLE-1** 200+ 次读取上限/顺序/淘汰语义/历史/重启 | A gen1：E1 确认 `life-e1` + 别名 `life-alias`（`already-seen` 原回执）。随后 A 共签发 220 个 handle（首读 + 219 次循环读）；抽样检查任何时刻行数 ≤64。结束后 `personal_view_handle` 恰 **64 行**，全为 A/gen1/revoked=0，按 rowid 顺序等于最后 64 个签发 token；首个 `issued[0]` 已被淘汰。到达 E2 后：新句柄确认 E2 `ok/replayed:false`；最近窗口内最新 handle 重放 `life-e1` 得 `ok/replayed:true` 原回执；被淘汰句柄以当前 E2 版本提交新命令 `life-evicted-attempt` → `stale-handle`，重放原命令 → `stale-handle`，零写入。`seenReceipt` 按原命令/别名仍返回原回执。历史快照 seen=2、receipt=2、alias=1 逐行不变；canonical `receipt/fact/event/grant` 逐行不变。连续 3 次 close/reopen 同一 SQLite/WAL：每次 reopen 行数仍 64，读一次后仍 64 且仅淘汰窗口最旧、追加新 token；历史逐行不变；最后被淘汰的窗口最旧句柄 `stale-handle` 且历史不变。 |
| **SEEN-LIFECYCLE-2** 撤权/重授权/多主体/重启 | A、B 各 80 次读：表 128 行 = A 64 + B 64，各自等于末 64 个 token，全 gen1/revoked=0。A 确认 E1 + 别名，B 确认 E1（独立回执）；历史 seen=2/receipt=2/alias=1。`revoke(A)` 后：A 的行立即全部清除（0 行），表仅剩 B 的 64 行且与撤权前逐行相同；A `personal_subject=2`，读取 `unavailable`，旧 A token 提交 `unavailable`，`seenReceipt(A)` `unavailable`，历史不变。B 仍正常读取（仍 64 行，窗口最旧被淘汰），新别名命令 `life-b-alias` 成功并返回原回执、可查。`grant(A)` 后 gen3、仍无 A 行；旧 A token 提交 `stale-handle`；A 旧主回执/旧别名回执仍可按 command 查到（authGeneration 1），但新基线 E1 `seen:false`；用新 handle 重放旧别名命令 `conflict`；新命令 `life-a-e1-gen3` → `ok/replayed:false`、新 receiptId、authGen3。随后 A gen3 共 151 个 handle：A 行=64（全 gen3，等于末 64 token）、B 行=64（全 gen1）、总 128，无 revoked/旧代残留；历史 seen=3/receipt=3/alias=2，旧代与 gen3 行均保留；被淘汰 gen3 句柄 `stale-handle` 且历史不变；`seenReceipt` gen3 回执可查。重启后仍 A64+B64；A 再读一次仍 64 且仅淘汰 A 最旧；历史逐行不变。 |
| **SEEN-LIFECYCLE-3** 事务回滚与旧临时库打开清理 | 先确认 E1 + 别名，再读 70 次 → 表恰 64 行 gen1（历史 seen=1/receipt=1/alias=1）。用独立临时 SQLite 连接创建 `BEFORE INSERT` 触发器（仅当 `NEW.subject='A'` `RAISE(ABORT)`），调用 observations 读取：插入在淘汰之后失败，owner 回滚，API 返回 `unavailable`；删除触发器后检查 handle 行**与失败前逐行完全一致（64 行、原 rowid/token/顺序不变）**，历史逐行不变——证明淘汰与插入同事务无部分状态。随后一次正常读取：淘汰最旧、追加新 token、仍 64 行，历史不变；被淘汰句柄 `stale-handle`。再模拟旧临时库：保留 64 活跃行，直接插入 50 条额外 A/gen1/active 行 + `revoked=1` A 行 + B 旧代 gen9 行 + 无 grant C 行（共 117 行）；重新打开 runtime 后 `seed` 清理/裁剪立即得到 **64 行**（全 A/gen1/revoked=0，无 revoked/旧代/未授权残留，最旧旧行被裁掉），历史 seen/receipt/alias 逐行仍不变；再读一次仍 64 且只淘汰当前最旧、追加新句柄；历史不变。 |
| **SEEN-LIFECYCLE-4** #71 recovery-aware 兼容与有界 | legacy 运行时先 seed、确认 E1(`life-rec-legacy-e1`)、别名(`life-rec-legacy-alias`)、再读 80 次 → handles 64、历史 1/1/1，close。以 `recovery:{mode:'fail-closed'}` 同路径启动：`started` 且 status `blocked`、incarnation 1；handle 行立即 **0**、grant 空、历史逐行不变；旧 token/旧命令 `unavailable`。显式 `admit` 合法当前重确认（A/R-101）→ `fresh-baseline-only`、incarnation 2；handle 0；fresh A 读取 authGeneration>1、E1 `seen:false`、`seenCount:0`；旧 token 提交 `stale-handle`；旧回执/旧别名 `seenReceipt` 仍返回原 legacy 回执（历史可查、不标记当前）；fresh 显式确认 `life-rec-fresh-e1` → 新 receiptId/authGeneration>1；fresh 别名 `life-rec-fresh-alias` → `already-seen` 新回执；历史 seen=2/receipt=2/alias=2 含 legacy 与 fresh 行。fresh 再读 199 次（共 200 个窗口 token）→ handles 恰 64，全 A/当前 gen/revoked=0，等于末 64 token；窗口首 token 被淘汰后 `stale-handle`；历史不变。第二次 `admit` → `fresh-baseline-only`、incarnation 3；handle 立即 0；前一 fresh token `stale-handle`；新基线 E1 未见、authGeneration 更高；再读 100 次 → 64 行全最新代次/revoked=0，等于末 64 token；历史仍 2/2/2。关闭后以 recovery-aware 重开 → `blocked`、incarnation 4、handles 0、grant 空、历史逐行不变；再次 `admit` → fresh incarnation 5，新基线 E1 未见、authGeneration 再升；读 81 次 → handles 64 全最新代次/revoked=0，历史仍逐行 2/2/2。 |

## 实际验证命令与结果

环境：Windows 11 x64，Node `v26.15.0`，SQLite `node:sqlite`，Chrome headless（Playwright channel chrome，360×760），Vite。`pnpm` PowerShell shim 仍为空/不可用（沿用既有直接入口 `node`/`node_modules/.bin/vitest.cmd`；Playwright `webServer` 经 Windows `pnpm.cmd` 正常启动）。以下均在最终生产源码（变异恢复后重建）上实跑：

| 命令 | 结果 |
| --- | --- |
| `node ./node_modules/typescript-native/bin/tsc -p tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | PASS，exit 0 |
| `node ./node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | PASS，exit 0，4 项目（contracts/presentation/core/dsh-plugin） |
| `node scripts/check-architecture.mjs` | PASS，exit 0；Source graph 43 modules / 109 declared edges；bundle 检查通过 |
| `node --test tests/architecture/*.test.mjs` | PASS，36/36，exit 0 |
| `node --test tests/integration/seen-lifecycle.test.mjs` | PASS，**4/4**，exit 0 |
| `node --test tests/integration/seen-surfaces.test.mjs` | PASS，8/8，exit 0（既有 #70 R1/R2 回归保持） |
| `node --test tests/integration/dp03-runtime-recovery.test.mjs tests/integration/dp03-restore.test.mjs` | PASS，17/17，exit 0（含 F1/F2/O1/marked-legacy/SIGKILL 等；最终全量集成中再次通过） |
| `node --test tests/integration/*.test.mjs` | PASS，**412/412**，exit 0（既有 408 + 新增 4） |
| `node_modules/.bin/vitest.cmd run tests/foundation` | PASS，2 文件 / 18 例，exit 0 |
| `node --test scripts/tests/*.test.mjs` | PASS，49/49，exit 0 |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | PASS，8/8，exit 0 |
| `node node_modules/@playwright/test/cli.js test --config tests/browser/playwright.config.ts` | PASS，10/10（foundation 1 + seen 4 + timeline 5），exit 0 |
| `git diff --check`；最终 `git status --short` | PASS；clean（仅文档提交后无未提交改动） |

### 定向变异敏感性（test-only 局部生产变异，已恢复源码备份并重建；不部署）

| 变异 | 实际结果（`node --test tests/integration/seen-lifecycle.test.mjs`） |
| --- | --- |
| M1 关闭 `purgePersonalHandles` GC（三句不再执行） | **FAIL，exit 1**：pass=2 fail=2；撤权/恢复后 revoked/旧代残留与未清理被检出 |
| M2 去掉 `readPersonal` 每主体活跃上限裁剪（`trimActivePersonalHandles`） | **FAIL，exit 1**：pass=0 fail=4；大量读取超 64 上限被检出 |
| M3 淘汰顺序反转为 `ORDER BY rowid DESC`（淘汰最新而非最旧） | **FAIL，exit 1**：pass=0 fail=4；最近窗口/最旧淘汰顺序反例被检出 |
| M4 `readPersonal` 异常路径把 `ROLLBACK` 改为 `COMMIT`（使淘汰部分生效） | **FAIL，exit 1**：pass=3 fail=1；触发器失败后 handle 行与失败前不一致被检出 |
| M5 清理时误删 `personal_seen` 历史（`DELETE FROM personal_seen`） | **FAIL，exit 1**：pass=0 fail=4；seen 历史被误删被检出 |
| 恢复源码备份并重建 | **PASS：4/4**；`git status --short` clean（恢复后仅报告文档提交） |

## 已知缺口、未测（Not Run）与残余限制

- **alias 行仍随新命令增长**：`personal_seen_command_alias`（及主 `personal_seen_receipt`/`personal_seen`）保留历史且无 TTL/上限；本轮按要求**不做 alias TTL/清理/复用回收**，其 replay 保留窗口/清理策略未设计，仍为合成切片边界。仅 `personal_view_handle` 行数有界。
- **重授权策略不变**：同主体重授权仍开新代次、不继承旧代次 seen 为当前已读（旧行留历史）；旧代次主/别名回执对当前授权主体仍按 command 可查（带旧 authGeneration/原 receiptId），不能重放为当前确认；未改变该产品策略。
- **无时间 TTL**：handle 淘汰是每主体读取时按容量/rowid 最旧及撤权/重授权/恢复/重启失效清理，不是按时间过期；活跃句柄不会因墙钟过期，长会话若持续刷新仍保留最近 64 个。客户端拿到 `stale-handle` 必须重新授权读取获取新 token（合成 UI 在 >64 次后台刷新后旧按钮提交可能得到 `stale-handle`，现有 10 个浏览器回归在正常规模通过，未改 UI 提示语义）；未验证真实宿主长会话/多 tab 的刷新策略。
- **总行数上界**：每主体当前代次活跃 ≤64，表不保留 revoked/旧代/未授权行，故总行数 ≤64 × 当前 R-101 授权主体数；未设跨主体共享全局上限，不宣称无限主体数下的固定全局常量。
- **不在本切片范围/未测**：无公共事件内容更正写入路径、独立 todo 域（沿用前序裁定 out-of-scope/派生表达）；真实 DSH 宿主/native slot/调用者认证/IPC、真实 Agent、真实外发通知/不可逆投递、企业接入/凭据/私有数据、发布部署/CI 未验证；多进程/多连接并发、崩溃/断电、SQLite BUSY/FULL/IO/磁盘满故障注入、真实 IPC 取消/重连未验证（本轮仅用临时 SQLite/WAL 触发器验证单连接事务回滚；单写入者 `BEGIN IMMEDIATE` 同步事务内完成检查/清理/写入）。独立复核/合流/阶段或产品验收未由实施者签发。

## 下一步建议

1. lead 将本候选（`51492a8`/`ce8cbc2` 与本报告提交）交独立复核，重点复跑：>200 读上限与 rowid 顺序、被淘汰句柄 `stale-handle` 零写入、撤权/重授权/恢复 fence/重启后无 revoked/旧代残留且历史逐行保留、触发失败回滚、recovery-aware blocked/fresh/re-admit 与既有 #71 F1/F2/O1/legacy/SIGKILL 回归。
2. 独立复核通过后由 lead/整合入口按维护者指示推进 main 合并与后续；alias/回执历史保留窗口与 handle 时间 TTL 等若未来需要，另行设计/评审，不扩张本切片。
