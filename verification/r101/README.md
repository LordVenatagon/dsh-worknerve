# R-101 首次改期的 SQLite 事务验证

[原任务 #49](https://github.com/LordVenatagon/dsh-worknerve/issues/49) · 2026-12-13 · 本地单项试验 1

本次用户要求真实推进一个后续小任务。只取 #49 动工前的 Windows 驱动验证。基于已独立复验的本地 M1 交接 `510aea2e6ac259ec978f3525bdcbb0f4c55ec6a6`，远程 main 为 `1630f193e9b77d0bbac872bb9c5297efa9617196`。单独分支 `codex/r101-sqlite-probe`。主会话只写本目录，非实施方用固定候选独立验证。沿用 #49，不启动整条业务链，不改变远程暂停、阶段验收和合并状态。

## 实施前确定的验收条件

[M1 存储试验](../../tests/foundation/runtime.test.ts) 已覆盖诊断记录和单表未提交退出。这里补验跨表改期的可见性、竞争和进程终止。预期来自 [J06](../../docs/architecture/software/README.md#j06)、[DD01 与事务设计](../../docs/architecture/software/KERNELS.md) 第 26–28、170、355、398 行和 [J05](../../docs/architecture/software/ENGINEERING.md) 第 293 行 XCON-01/02 的适用部分。

| 给定情形 | 新连接必须看到的结果 | 拒收条件 |
| --- | --- | --- |
| 首次改期，原计划和当前日期均为 2026-12-18 | 提交后原计划不变，当前日期变为 12-20。事实、证据、改期事件、checkpoint、receipt、journal 同时可见 | 任何字段缺失、原计划被覆盖或多出事件 |
| 子进程已写部分数据，尚未提交 | 另一连接只能读到旧状态，竞争写入报告 SQLITE_BUSY。强制终止持锁进程后重开仍是旧状态，能够重新写入 | 读到半成品、另一个写事务成功或遗留半次更新 |
| 子进程已提交，未向调用者返回回执即被终止 | 重开后全组存在。同键同摘要重试取回同一回执，不重复写入。异摘要被拒绝 | 仅凭内存判断成功、重复事件、错误覆盖 |
| 临时数据库写入受限 | 在写入过程中得到 SQLITE_FULL，重开后全部保留旧值 | 用普通抛错冒充 SQLite 故障，或失败推进水位 |

范围仅含公开合成输入、临时文件和内置 node:sqlite。使用独立字面预期，不读取生产库。SQLite 的互斥锁不能证明宿主唯一可信身份、授权、进程接管或文件保护。未接 Adapter、业务装配或 UI，不冻结生产表结构。

## 独立复验记录

**本次本机试验 PASS。** 实施前判据固定在 `058614b`。GPT-6.2 Sol 独立复核者在另一干净检出实跑 `cbe93b6ca9392ead7d6f87574b8db06255d6cb3b`，与判据提交相比仅新增 [合成事务](fixture.mjs)、[受控子进程](writer.mjs) 和 [独立预期与断言](sqlite.test.mjs)。复现入口如下，无第三方依赖。

```powershell
node --test verification/r101/sqlite.test.mjs
```

Windows、Node v26.15.0、SQLite 3.54.1，实际 source_id 为 `2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76`。每个连接核对 foreign_keys=ON、journal_mode=WAL、synchronous=FULL、busy_timeout=75 ms，禁用扩展加载。75 ms 仅用于试验。首次自测错误地按 busy_timeout 取列，实际列名是 timeout，修正为核对唯一返回值。实施方连续十轮均为 4/4，独立检出 4/4，退出码 0。

| 原要求 | 观察到的结果 |
| --- | --- |
| [J05 第 293 行](../../docs/architecture/software/ENGINEERING.md) 首次改期 | 重新连接，原计划仍为 12-18，当前日期 12-20。六表逐行核对，包括一条改期、覆盖状态、进度、回执及标记 R-101 待重算的日志。 |
| [J03 第 619 行](../../docs/architecture/software/STRUCTURE.md) 原子组，DD01 第 170 行故障注入 | 写进程已更新当前日期、证据、事件和进度，未写回执和日志。进程间信号确认事务仍开着。另一连接只见旧状态，申请写锁实际收到 SQLITE_BUSY (5)。强制终止子进程，重新打开全组为旧状态，再次写入成功。 |
| J05 同键重放，DD01 第 398 行丢失应答 | 子进程 COMMIT 后停在应答前。独立连接读取已提交的随机回执，随后强制终止子进程。重开后同键同摘要返回原回执，异摘要拒绝，仍只有一次改期。 |
| [DP-03 第 448 行](../../docs/architecture/software/KERNELS.md) 容量错误 | 将临时库 max_page_count 限于现有页数，触发器确认事实更新后插入较大证据。实际返回 SQLITE_FULL (13)，重开仍为旧状态。未占满系统磁盘。 |

独立复核者另外在临时副本中分别引入提前退出、错误重放回执、放行异摘要、漏写 journal、提前 COMMIT、覆盖原计划，六种变异都被拒绝。实现仅能说明固定合成输入的事务性质，示例的命令键和摘要不代表生产身份或摘要算法。

**既有工程回归。** 同一候选运行 `pnpm install --offline --frozen-lockfile`、`pnpm check:deps`、`pnpm typecheck`、`pnpm build --skip-nx-cache`、`pnpm test`、`pnpm test:governance`、`pnpm typecheck:browser`、`pnpm test:browser`、`pnpm project:coverage` 全部退出 0。四包重建，原有 78 项产品回归、40 项治理和 1 项浏览器测试通过。新增四项单独运行。

**证据分界。** 旧 M1 的 `pnpm project:coverage --handover` 在 `510aea2` 返回 linked，在本候选按预期退出 1，原因为 checkout changed since verification。保留旧基线，未借用其验收。本任务独立依据为上述冻结判据、实跑和反例。M2 没有登记为已验收。移除试验只需不合入本分支，原工作树与根配置不变。

**NOT RUN。** 本次没有实际 DSH 宿主加载、ACL、空闲时的唯一 owner 准入与接管、权限撤销、真实 IPC、断电、IOERR、备份迁移、HTTP 采集及第二次改期。H3、DP-03、XCON 和 #49 整体仍待各自验收。后续获准推进时须区分可信写入者资格与数据库事务锁，并在实际业务入口重新验证。
