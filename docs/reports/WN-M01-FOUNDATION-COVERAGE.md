# WorkNerve #50 · M1 基础交付与接手验证

## 2026-12-14 · 维护者验收 M1，恢复 M2 #49

[父事项决定](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7692749711) 确认 [M1 阶段验收通过](https://github.com/LordVenatagon/dsh-worknerve/issues/50#issuecomment-7692754908)，验收基准为 main `687653abf39ba6de85cf71f2294b2b60f384a9da`。依据包括 [独立复验](https://github.com/LordVenatagon/dsh-worknerve/issues/50#issuecomment-7690403907) 和 [#72 第四轮复核与合流回执](https://github.com/LordVenatagon/dsh-worknerve/issues/50#issuecomment-7692288641)。[恢复 #49](https://github.com/LordVenatagon/dsh-worknerve/issues/49#issuecomment-7692762785) 是单独决定，仅限原合成范围，仍须独立审查。Electron 专项继续后置，#52 的可信证据机制另行跟踪。机器检查仍返回 `formalExit: unverified`，本次未修改签发机制。

下文的暂停、待决定和复验结果均按当时基准保留。[原交接记录](https://github.com/LordVenatagon/dsh-worknerve/blob/687653abf39ba6de85cf71f2294b2b60f384a9da/docs/reports/WN-M01-FOUNDATION-COVERAGE.md) 绑定 `51c008c`。本次只更新文档和交接引用，未重跑产品矩阵，未更改实现、设计锚点或原验收结果。

## 2026-12-14 · 补齐 4 项当期义务登记（第二轮）

**结论：独立复验指出的 4 项未映射当期义务已拆成 5 个精确义务 ID，并各自绑定可复跑守卫；覆盖映射由 71 条增到 76 条。维护者批准 A 方案后，第四轮整改把 workflow 守卫改为真实 YAML 结构解析，并把 J05 记录明确为 handover-only。本轮只补 #50 的 M1 义务枚举与证据，不修改 #52 的证明/签发机制，未触碰 #53 的 registry/快照代码，不签发阶段退出、不恢复 #49。**

**归属修正。** 上一节把 4 项登记整体归给 #52 的覆盖机制范围。复核后拆分：义务内容与 M1 证据属 #50（J04 B.0 要求“任何未映射的当期必需结果直接阻断阶段退出”，#50 负责登记实际证据）；#52 负责覆盖证明的可信性、证据摘要绑定与协同自削弱防护，本轮未改。故本节补齐内容侧登记；机制侧缺口仍留在 #52。

### 新增义务与证据

原复合项「Atlas 原件与原 P2 覆盖/原 oracle 保持」跨越两条权威文本，故拆为 `legacyOracle`（M1 continuity 行）与 `atlasP2Original`（FR13/P2 行），避免用一条不覆盖 Atlas/P2 的锚点充数。

| 义务 ID | 设计锚点 | 证据 | 守卫 |
| --- | --- | --- | --- |
| `legacyOracle` | J04 B（M1 continuity） | SIM03 `oracle.json`（12 checkpoint）与 SIM04 `oracle.json` 的 LF 规范化摘要与守卫内独立钉定值一致；报告仍引用固定 `e8a00f1`。 | `tests/architecture/frozen-assets.test.mjs` |
| `atlasP2Original` | J04 J05 §6.7.3（FR13/P2） | 冻结 Atlas 交接包 10 项摘要与可变 `SHA256SUMS.txt` 双重核对（期望值独立硬编码）；原 P2 37 项 ID 与整表文本摘要一致。 | `tests/architecture/frozen-assets.test.mjs` |
| `unsupportedVsEmpty` | J04 B.1 §3 | 未知能力返回 `unsupported`；未取得源覆盖即使结果为空仍为 `coverage: unknown`，不返回假 complete；缺失与无权同形。 | `tests/integration/view.test.mjs` |
| `j05Evidence` | J05 §6.7.4 | 报告内 J05 记录标注 `recordScope: handover-only`：`evidenceCommit` 必须等于 `Candidate`，`implementationSHA` 必须是被复核的 M1 实现，`designBaseSHA` 必须解析到已评审的 `ENGINEERING` blob，evidenceRef 必须是 evidenceCommit 上的 blob；`oracleRef@version` 实际重算 rc.2 Git blob；fixture/clock/seed/barrier、prohibited outputs、cleanup/recovery 齐全。 | `scripts/tests/m1-j05-evidence.test.mjs` |
| `ciLeastPrivilege` | J04 B（CI 句） | 用真实 YAML 解析器读取结构：顶层与 job 级权限、jobs/steps、任意位置的 secrets 均在解析后检查；flow 映射、引号/显式键、锚点不能绕过；写权限仅 pages.yml deploy 的 `pages`/`id-token`；action 全部 40 位 SHA 固定且各有一条带 `vX` 注记的规范 `uses` 行；checkout 的 `with.persist-credentials` 必须是布尔 false；CI 使用 `--frozen-lockfile`。 | `tests/architecture/workflow-policy.test.mjs` |

`docs/architecture/engineering-control.json` 与 `scripts/design-coverage.mjs` 同步登记；`scripts/tests/design-coverage.test.mjs` 显式断言 5 个 ID 存在，删一项即 `unassigned`；新义务锚点还钉定必须出现的原文关键字，锚到无关行会报 `wrong anchor text`。

### 验证（候选 `51c008c799dcba7a798dea1299d1f452a9da756d`）

| 命令 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile --ignore-scripts`、`pnpm build --skip-nx-cache` | PASS（本轮基线上执行；加固提交只改测试、登记与证据，未改依赖或构建输入） |
| `pnpm test` | PASS：架构 36（含 11 项新守卫：3 冻结资产 + 8 workflow 结构）、集成 27、Vitest 18、交接 8 |
| `pnpm test:governance` | PASS，46/46 |
| `pnpm project:coverage` | PASS，76 条映射、`errors: []` |
| `pnpm project:coverage --handover` | PASS，`linked`，Candidate `51c008c`，`formalExit` 仍 `unverified` |

两轮复核列出的具体绕过（`uses` 注释/引号/空格变体、注释掉的 `persist-credentials`、flow-style 或 job 级写权限、`SECRETS` 大小写、篡改 PNG 并同步改写 `SHA256SUMS.txt`、P2 改行文本或行间注入、伪造任意祖先 `implementationSHA`、evidenceRef 指向目录、锚到无关行、删除新义务）已在临时 worktree 逐项复验为阻断。

### 第三轮独立复核：仍阻断（未合流）

第三轮复核在 `565068f` 上确认上述旧攻击集已阻断，但新发现两项 High，因此判 **FAIL**，PR #72 保持 draft、不合流：

1. **workflow 结构绕过。** 整个 `jobs` 写成 flow 映射后，job 级 `permissions: { contents: write }`、未固定 `actions/checkout@v4`、`persist-credentials: true` 同时存在，守卫仍 7/7 通过；`- {uses: ...}`、锚点/显式键写法同理。现守卫按行首键匹配，无法覆盖 flow 结构。
2. **J05 记录在其声明的提交上不可复跑。** 记录在本报告提交才加入，但字段 `implementationSHA=evidenceCommit=5e44403`；在 5e44403 上 J05 测试 2/4 fail、`--handover` blocked。记录与“在该提交加入/通过”的表述不一致。

这两项在第三轮后按循环上限停止；维护者随后明确批准 A 方案，第四轮按结构性整改继续：

1. **workflow 守卫改为结构级。** 新增声明依赖 `yaml@2.9.0`（catalog、ISC），`tests/architecture/workflow-policy.test.mjs` 解析每个 workflow 后检查 `permissions`（顶层与 job 级）、`jobs/steps`、secrets、固定 action、checkout 凭据与 frozen lockfile；flow/引号/显式键/锚点不再能跳过。版本注记仍要求每个固定 action 恰有一条规范 `uses:` 行。
2. **J05 改为 handover-only。** 记录显式声明 `recordScope: handover-only`；`implementationSHA` 钉定被复核的 M1 实现（`ad61558`），`designBaseSHA` 必须解析到已评审的 `ENGINEERING` blob（`77665d8c…`），`evidenceCommit` 等于 `Candidate`，且 evidenceRef 必须在该提交上以 blob 存在；不再声称记录在 `implementationSHA` 上可复跑。

两项修复后已用反例复验：flow `jobs`、`- {uses: ...}`、锚点/显式键、job 级写权限、大写 `SECRETS`、YAML merge key、未固定的 reusable workflow、任意祖先 `implementationSHA`、目录型 evidenceRef 均被阻断。

治理 CI 的 checkout 原为 depth 1，J05 的“SHA 必须是 HEAD 祖先”断言在 CI 上正确失败；修复方式是改为 `fetch-depth: 0` 拉取完整历史，而不是弱化断言。

### J05 证据记录

本记录随报告提交，声明为 handover-only：`implementationSHA` 是被复核的 M1 实现 `ad61558`，`evidenceCommit` 等于文档更新后的候选 `9bf0b72`，机器校验见 `scripts/tests/m1-j05-evidence.test.mjs`。

<!-- J05 evidence -->
```json
{
  "taskId": "WN-M01-FOUNDATION-COVERAGE",
  "requirementRef": "J04 B.0 / J05 §6.7.4；#50",
  "caseId": "M1-FOUNDATION-HANDOVER",
  "recordScope": "handover-only",
  "oracleRef": {
    "ref": "reference/S1-RC02-05/schemas/protocol.json",
    "version": "943f53f97df6ddc1e965c9e77eeba790d4eeab0b"
  },
  "designBaseSHA": "f431677816aa8952d30b228949fea8196b44ab2f",
  "implementationSHA": "ad61558ebb217b189b70d30276570aad39b2b426",
  "evidenceCommit": "9bf0b72cee42929f36caba5e54c0ec624842281a",
  "artifactDigest": "not-applicable：交付为源码与单一锁文件，未发布制品；以 implementationSHA 与 pnpm-lock.yaml 为准",
  "fixtureRef": "tests/fixtures/requirements.mjs",
  "fixtureVersion": "public synthetic A/B fixture（R-101/R-102），随 implementationSHA 固定",
  "clock": "合成固定日期：R-101 计划 2026-12-18、R-102 计划 2026-12-21",
  "seed": "无随机种子；fixture 与断言均为确定性",
  "barrier": "无跨进程时间屏障；集成用例以显式 close/restart 与取消信号驱动",
  "environment": {
    "os": "Windows 11 10.0.26300.0",
    "node": "26.15.0",
    "pnpm": "12.27.0",
    "sqlite": "3.54.1（Node 内置 node:sqlite）",
    "dsh": "0.3.0-rc.1",
    "cordis": "4.2.0",
    "browser": "Chrome 158.0.8127.109"
  },
  "preconditions": "锁定安装 main ad61558；仅公开合成 A/B fixture；不访问企业环境；覆盖检查在独立 worktree 执行",
  "commands": [
    "pnpm install --frozen-lockfile --ignore-scripts",
    "pnpm check:deps",
    "pnpm typecheck",
    "pnpm build --skip-nx-cache",
    "pnpm test",
    "pnpm test:governance",
    "pnpm project:coverage --handover"
  ],
  "expected": [
    "A 只读 R-101、B 只读 R-102；A 读 R-102 与不存在 id 同形不可用",
    "未知能力返回 unsupported，未取得源覆盖返回 coverage unknown 而非 complete",
    "冻结 Atlas 原件、原 P2 37 项与 SIM03/04 oracle 不被改写",
    "覆盖登记逐项映射 76 条义务，缺一项即 blocked"
  ],
  "prohibitedOutputs": [
    "未授权主体看到隐藏需求、存在性或私有标题",
    "未知能力或缺失源覆盖被返回为 ok 的空 complete",
    "撤权后旧视图、旧句柄继续返回数据",
    "未映射的当期义务被静默省略而交接仍显示 linked"
  ],
  "observed": "PASS（实现侧自测）：五类新增义务均有可复跑守卫；A/B 授权与 unknown/unsupported 语义、冻结资产、结构级 CI 策略与 J05 绑定测试通过（本记录为 handover-only）",
  "result": "PASS",
  "evidenceRef": [
    "tests/architecture/frozen-assets.test.mjs",
    "tests/architecture/workflow-policy.test.mjs",
    "tests/integration/view.test.mjs",
    "scripts/design-coverage.mjs",
    "docs/architecture/engineering-control.json"
  ],
  "cleanupRecovery": "runtime.close() 逆序释放托管资源；重启后旧句柄与旧视图返回 unavailable；临时库与 worktree 已清理，git status 为空",
  "limitations": [
    "宿主探针依赖已安装的桌面宿主，不在 CI 内，升级漂移需手工复验",
    "Electron 桌面专项按维护者批准后置",
    "本记录是 handover-only：随本报告提交，不在 implementationSHA 上复跑；evidenceCommit 含原守卫、登记、CI 策略及后续文档更新",
    "真实企业接入、完整 M2 纵向链与产品验收不在本记录范围"
  ],
  "reviewer": "not-run：本记录为实现侧证据；独立复核结论见 #50 的 #72 交付回执，不代签独立验收或阶段退出",
  "nextAction": "维护者已另行验收 M1 并恢复 #49，按 #49 原范围接续"
}
```
<!-- /J05 evidence -->

### 状态分层

| 层级 | 状态 |
| --- | --- |
| 实施完成 | 是（登记与守卫） |
| 自测通过 | 是 |
| CI 通过 | 见 PR #72 checks（本轮最终提交） |
| 独立复核 | 前三轮 FAIL；第四轮按 A 方案整改后 PASS，增量复核见 PR #72 审查记录，不代签阶段退出 |
| 工程验收 | 未签发 |
| 阶段退出 | 未签发，待维护者决定 |
| #49 | 保持暂停 |

### 剩余缺口

1. 机制侧：证据内容未绑定摘要、协同自削弱、接受事件 SHA 不被本地校验、`--handover` 不在 CI——归 #52/#44，本轮未改。本轮的硬编码期望值仍可在同一提交内被协同改写，只降低而不消除该风险。
2. 宿主探针仍不在 CI，依赖已安装桌面宿主；Electron 后置。
3. 阶段退出仍须维护者决定；`formalExit` 保持 `unverified`。

## 2026-12-14 · 独立复验回执与宿主证据修复

**结论：M1 工程结果在固定基准上复验通过；发现并修复一处使宿主举证无法在现行安装上复现的缺陷；阶段退出仍未签发，且覆盖登记还有未映射的当期义务。**

本轮由未参与 M1 实现的协调会话组织。设计义务由独立上下文的只读 Validator 从 §12、J04/J05、DD01/02/09 重新枚举，不以 #50 清单或 B.0 索引自证完整性；反证由另一独立上下文在自己的隔离工作树执行；运行时矩阵与缺陷修复由协调会话实跑。M1 工程实现非本会话交付，故本回执不代签阶段退出。

- **基准与交付。** 基准 `f431677816aa8952d30b228949fea8196b44ab2f`（main，PR #59 合流）；本轮修复交付 `1e0b23f050e451f0db8b2970305158f5a898dccb`。复验在 `git worktree` 独立检出执行，起始工作树无改动。
- **环境。** Windows 11 10.0.26300.0、Node 26.15.0、pnpm 12.27.0、TypeScript 7.0.2（`typescript-native`）、Nx 24.1.1、Syncpack 15.5.0、Effect 4.2.0、React 19.3.1、Vite 8.2.4、Vitest 4.1.12、Playwright 1.65.2、esbuild 0.28.2、Ajv 8.18.0、SQLite 3.54.1（Node 内置）。宿主为 DSH **0.3.0-rc.1**（内置 Node 24.22.3、Cordis 4.2.0）；Chrome 158.0.8127.109。

### 发现的缺陷与修复

**宿主举证在现行安装上不可复现（已修复）。** 本节之前的宿主验收绑定 DSH 0.2.2-rc.5 / Cordis 4.1.0。现行安装为 0.3.0-rc.1 / Cordis 4.2.0，`pnpm test:host:client` 在未修改的 `f431677` 上失败：探针页面显示 `unavailable`，路由请求返回 400。

根因经实测确定，不是断言或产品代码问题：Cordis 4.2.0 要求显式注入嵌套服务，`ctx.connection.admit` 内部读取 `connection.authentication`；夹具只声明 `inject = ['connection', 'loader', 'webServer']`，属性访问抛出 `cannot get property "connection.authentication" without inject`，handler 未写出响应，宿主以 400 拒绝。

修复只补声明 `'connection.authentication'` 并注明原因，**未改动任何断言**。修复后原四类断言全部通过：认证读取返回 R-101、匿名请求 401、指定他主体 400、Loader 卸载撤回路由与 React 槽位并释放后端资源。宿主探针不在 CI 内（需要已安装的桌面宿主），因此该升级漂移此前不会被自动发现。

### 实跑矩阵

除 `--handover` 一行外均在本节交付提交 `1e0b23f` 上实跑，退出码为 0。`--handover` 的判定依赖报告自身的 `Candidate` 行，故在报告更新后的 `432982f` 复跑；在 `1e0b23f` 上它按设计报 `blocked` / `checkout changed since verification`。

| 命令 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile --ignore-scripts` | PASS，159 包，供应链策略通过 |
| `pnpm check:deps`、`pnpm typecheck` | PASS |
| `pnpm build --skip-nx-cache` | PASS，4/4 无缓存构建 |
| `pnpm test` | PASS，架构 25、集成 27、Vitest 18、交接 8 |
| `pnpm typecheck:browser`、`pnpm build:browser`、`pnpm test:browser` | PASS，Chrome 1/1 |
| `pnpm dev:harness` | PASS，A 得 R-101、B 得 R-102 |
| `pnpm test:host` | PASS，ACTIVE / RELEASED / UNLOADED |
| `pnpm test:host:client` | 修复前 FAIL（400），修复后 PASS |
| `pnpm project:coverage --handover` | 报告更新（`432982f`）后 PASS，`linked`，`formalExit` 仍 `unverified`；交付提交上按设计为 `blocked` |
| `pnpm test:governance` | PASS，41/41 |
| `pnpm audit` | PASS，各严重级别 0 |

### 反证结果

| 反证 | 结果 |
| --- | --- |
| 登记侧删项：删单条、删整族、换成真实无关 id、改形似 id，或把当期项改为后置 | **PASS**，均以 `unassigned` / `wrong, duplicate or unknown mapping` 阻断，退出 1 |
| 报告侧降级：把当期项由 PASS 改为 HANDOFF，或伪造 `accepted` 事件并给出合成 proofs | **PASS**，`reviewIndex` 变 `blocked`，且 `formalExit` 恒为 `unverified`、`exitBlockers` 恒含 `trusted_stage_decision_missing` |
| 错误或陈旧候选 SHA | **PASS**，树不同即阻断；树等价祖先被接受，属绑定工作树而非提交身份 |
| 窄仓储边界：整批提交、第二行约束失败整批回滚、关闭重开持久化、关闭后拒用、空批次拒绝 | **PASS**，独立探针 8/8，覆盖主键与 CHECK 两类约束失败 |
| 机制侧自削弱：候选在同一提交内同时削弱 checker 清单、治理测试与证据文件 | **FAIL（未强制）**，见下 |

### 残余风险与阻断项

1. **机制侧自削弱无法本地检测。** `scripts/design-coverage.mjs` 的义务清单（`groups`）为硬编码；删除其中一条（同一设计行上的其他义务仍在）不会触发 `unmapped source row`，71 条总数只由同一提交可改的测试断言。证据检查 `hasEvidence` 只验证路径存在于 `git ls-files`，不校验内容摘要，因此删项测试可被改为空断言而套件仍绿；隔离工作树已复现：削弱后纯检查仍 `linked`、`70` 条、`coverageErrors: []`。未提交改动会被 `checkout changed since verification` 拦住，已提交的协同削弱只能靠独立复核对照 main 的 diff 发现。归 [#52](https://github.com/LordVenatagon/dsh-worknerve/issues/52) 与 [#44](https://github.com/LordVenatagon/dsh-worknerve/pull/44) 的可信签发与证据摘要绑定范围，不属 #50 工程范围。
2. **接受事件的 SHA/PR 不被本地门禁校验。** 格式合法的伪造 `accepted` 事件可通过 `validate` 与 `checkCoverage`，真实性只能由 `scripts/engineering-snapshot.mjs` 的 GitHub 采集证明。同上归 #52。
3. **`--handover` 不在 CI 中执行。** `engineering-control.yml` 只跑映射检查与治理单元测试；报告级篡改不会被 PR CI 拦住。
4. **覆盖登记仍有未映射的当期义务。** 独立枚举指出以下当期要求没有独立义务 ID；按 J04 B.0「任何未映射的当期必需结果直接阻断阶段退出」，须先登记或由维护者明确批准后置：Atlas 原件与原 P2 覆盖/原 oracle 保持；未实现能力须返回 `unsupported`/`deny`、不得返回假 `empty-complete`；J05 证据字段（`oracleRef@version`、artifact 摘要、prohibited outputs、cleanup/recovery、reviewer）；CI least privilege 与固定 actions/lock。*（2026-12-14 第二轮已把这 4 项登记为独立义务 ID 并绑定守卫；机制侧防护仍归 #52，见上节。）*
5. **宿主探针依赖已安装的桌面宿主，无法进入 CI**，宿主小版本升级不会自动触发复验。建议由 J04 H1/H2 承接或另行安排定期复验。

### 判定

- **M1 工程结果：通过**（固定基准 + 修复交付，实跑证据如上）。
- **宿主专项：通过**，证据现绑定 DSH 0.3.0-rc.1；Electron 桌面仍按维护者批准后置。
- **阶段退出：未签发。** 需维护者阶段决定；第 4 项未映射义务已在第二轮登记，机制侧与宿主探针缺口见上节。`formalExit` 保持 `unverified`；#49 保持暂停。
- 下方各节为历史记录，除标注为已被 #58 取代的 SQLite 与窄 repository 行外保持原样；其结论以本节为准。阶段与任务状态以本文开头的 2026-12-14 节为准。

## 2026-12-14 · #58 合流后复验

**工程复验通过，#50 待独立回执和维护者决定。** `codex/m1-closeout` 从 [main 9475d6170a91735ab83aa2b2b8310d03a93502e4](https://github.com/LordVenatagon/dsh-worknerve/commit/9475d6170a91735ab83aa2b2b8310d03a93502e4) 检出。产品与宿主复跑对应提交 `1825815d7141061eb84486980c837396f4318d82`。下表 Candidate 为追加开发期合并委托后的提交，较上述复跑仅改 AGENTS.md、两份治理指南和本报告。产品与宿主沿用相同输入的复跑结果，治理测试与交接检查在新候选重验。原独立接手仍对应 [f739a14 及其报告](https://github.com/LordVenatagon/dsh-worknerve/blob/510aea2e6ac259ec978f3525bdcbb0f4c55ec6a6/docs/reports/WN-M01-FOUNDATION-COVERAGE.md)。本轮由修改登记的同一会话复跑，不代签新提交的独立验收。

- **差异核对。** 原报告提交至 #58 合流仅新增 `verification/r101/` 四个试验文件。旧交接检查在合流后退出 1。新候选仅更新 J04 状态、登记、覆盖检查、快照和治理测试。与 f739a14 比较，产品、测试夹具、接手探针、依赖和锁无变更。保留全树检查，仅排除本报告。
- **任务逐项核对。** #50 前八项的覆盖、协议、运行时、存储、前端、宿主、测试构建和依赖证据见下表。许可与供应链审计沿用同锁历史记录。第九项的删项、错误后置、错误交付引用均有反例。独立复核仍须审查本轮登记和设计状态差异。Electron 经批准后置，#49 保持暂停。
- **Windows 隔离检出。** Node 26.15.0、pnpm 12.27.0。以下各项退出 0。设置 `NX_DAEMON=false`、`NX_NO_CLOUD=true`，宿主使用下文相同获准安装与隔离配置。

| 命令 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile --ignore-scripts`、`pnpm check:deps`、`pnpm typecheck`、`pnpm build --skip-nx-cache` | PASS，四包构建 |
| `pnpm test`、`pnpm dev:harness` | PASS，架构 25、集成 27、基础 18、交接 8，合成 A/B |
| `pnpm typecheck:browser`、`pnpm build:browser`、`pnpm test:browser` | PASS，Chrome 1/1 |
| `pnpm test:host`、`pnpm test:host:client` | PASS，Loader 与 Web 双端装载、认证和释放 |
| `pnpm project:coverage`、`pnpm test:governance` | PASS，71 条映射、41 项治理测试 |
| 报告提交后执行 `pnpm project:coverage --handover` | PASS，linked，阶段仍为 unverified |

**决定边界。** 用本轮 collect/calculation 只读核对 GitHub 主线，数据 current，登记 1/2。#58 的 head 为 `cadeb4e0a3c6545065400860c997952d70f9272f`，合流为 `9475d6170a91735ab83aa2b2b8310d03a93502e4`。#54、#56 只覆盖部分要求。未写入接受事件。独立回执须对应实际交付 head，维护者决定须对应实际合流 SHA，二者分别关联 #50。不得以本地候选替代远端合流。阶段决定仍缺可信输入，#52 保持 Not Operational。若证据失效，撤回对应补证并重验，保留 #37 原范围。

## 2026-12-13 · 本地组合候选独立接手（历史）

**本地工程复验通过，提交维护者判断。** 固定候选 `f739a14` 的 78 项产品回归、40 项治理检查、1 项浏览器测试全部通过，双宿主命令通过。独立复核确认交接索引对应 6 条原证据、60 条当期核对、5 条后续条件。实测逐一替换本表 71 个义务 ID 均被拒绝，换成无关的已跟踪文件也被拒绝。索引不能判断原文是否还有未被枚举的义务。

**#50 的工程复核与阶段决定分开记录。** 当前核对的是本地 `codex/stage-capability-review`，远程 main 仍为 `1630f193e9b77d0bbac872bb9c5297efa9617196`。主线当时的仓储缺口见 [J04 B.0](../architecture/software/ENGINEERING.md)。以下记录对应补齐后的制品。未推送、未合并、未替维护者接受 #50，未恢复 #49。#52 仍未通过正式运行验收。

先按 [设计原文](../architecture/software/ENGINEERING.md) 与未编号的 [DD09](../architecture/software/WORKBENCH.md) 拆分，保留 #37 原范围，#50 在同一任务下分工。本次由主会话整合共享 composition、包出口、工作区配置和测试。GPT-6.2 Sol 另起上下文复核设计、依赖、构建制品及真实宿主。未给空白 assignee 虚设负责人。

| 核对位置 | 当时结论与动作 |
| --- | --- |
| 主线 `1630f193` | [初审记录](PROJECT-DESIGN-AUDIT.md) 的 4 项产品反例仅 1 项通过。旧快照在内存去掉 #50 后误报 1/1 就绪。 |
| `5876685` → `3dc4fd3` | 先核对 38 条任务映射，再修复关闭、精度、仓储和连接。产品反例 4/4 转绿。独立复核仍拒收，发现同回调退订、旧请求占用新代容量、可信启动对象删除授权函数后直连降级。5 个新增用例在旧制品均失败。另发现快照能删掉阶段前置，且登记满额会误报阶段就绪。 |
| `e2b363a91caabbbc9e84f1e56c8025c72a2171a4` | 5 个反例全部转绿。独立测试从构建后的 backend 入口另写探针，重复注册三次移除一次仍通知两次，移除验证器拒绝在途请求和直连，容量 1 时同步重启的首次 B 查询成功。 |
| 下列组合候选 | 生产代码与上一行一致。严格检查 peer 依赖，拆出单独能失败的设计条件，经独立复查补入 71 条原文到任务的核对和交接索引。登记接受计数、阶段决定和恢复授权分别呈现。 |

### 原文到实际证据

本表首列与 `pnpm project:coverage` 输出的 id 对应，可查原文件、行号、任务与后续条件。ORIGINAL 仅指 #37 原证据，PASS 限于右列所述 M1 行为，HANDOFF 保留后续义务。用 `pnpm project:coverage --handover` 核对下列提交与当前树，报告本身可单独交接。

<!-- M01 evidence -->
Candidate 9bf0b72cee42929f36caba5e54c0ec624842281a

| 设计条目 | 结果 | 入口、反例与适用范围 |
| --- | --- | --- |
| `baseline, continuity` | ORIGINAL | [旧回归](WN-M01-FOUNDATION.md) 与固定 e8a00f1 的 SIM03/04 原 33 项及 12 个 checkpoint。 |
| `workspace, composition, architecture, handover` | ORIGINAL | [#37 的包、端口及修订](WN-M01-FOUNDATION.md) 和 #38/#39 原交付。沿用原验收，不扩为整个阶段。 |
| `effect, cancellation` | PASS | [Scope/Layer 与取消](../../tests/foundation/runtime.test.ts) 实际中断 fiber，回收托管资源。 |
| `acquisitionFailure, releaseAndRestart` | PASS | [生命周期负例](../../tests/integration/foundation-boundaries.test.mjs) 覆盖部分启动回滚、逆序等待、获取时重入、释放失败禁用及重启旧句柄失效。 |
| `canonicalCodec, codecExamples` | PASS | [Ajv 正反例](../../tests/integration/canonical-rc02.test.mjs) 使用冻结 fixture，拒绝错误 epoch、版本、时间和未知字段。 |
| `exactRevision, resultFailure, schemaHash` | PASS | [wire 入口](../../tests/foundation/canonical.test.ts) 核对原始数字词法，合法指数整数通过，舍入小数、下溢和非安全整数拒绝。返回 invalid-data 或 forbidden，rc.2 schema Git blob 保持 943f53f97df6ddc1e965c9e77eeba790d4eeab0b。 |
| `driver, repository, rollback, reopen` | PASS | [实际托管仓储](../../tests/foundation/runtime.test.ts) 经 foundationChecks.record / lookup 测整批提交、部分失败整批回滚、重启持久化及旧句柄拒绝。SQLite 3.54.1 WAL，仅本地诊断记录。 |
| `accessBoundary, subjectIsolation, unknownCoverage` | PASS | [最小投影](../../tests/integration/view.test.mjs) 合成 A/B 分别只读 R-101/R-102，不存在与无权同形，未取到覆盖保持未知。 |
| `unsupportedVsEmpty` | PASS | [能力边界](../../tests/integration/view.test.mjs) 未知能力返回 `unsupported`；未取得源覆盖即使可见结果为空仍为 `coverage: unknown`，不返回假 complete。 |
| `scopeOwner, proofOwner` | PASS | [Authorization](../../packages/worknerve/src/kernels/authorization/index.ts) 通过 bindRequirementReader → mayRead 逐项确认。可信 bootstrap 的 authorizePeer 提供 channel、subject、scope、destination。请求自报字段无效。未签发生产 proof。 |
| `fenceOwner, guardOwner` | PASS | [连接复核入口](../../packages/worknerve/src/capabilities/view-sessions.ts) 在读取和返回前核对当前连接、代次和可信授权。已核实 M1 边界。正式 fence / guard 属 DD02，Transaction 在写入时、交付端在消费时复查，见后续任务。 |
| `unsubscribe, destination, connectionGeneration, boundedQueue` | PASS | [真实包集成](../../tests/integration/foundation-boundaries.test.mjs) 拒绝未知目的地、旧连接及超额读取，按注册独立退订。[压力探针](../../verification/handover/design-audit.mjs) 直连和托管各突发一万次，默认各放行 64，超额在查源前拒绝。 |
| `license, provenance, integrity, controlledScripts` | PASS | [工作区约束](../../pnpm-workspace.yaml) 与单一 [lock](../../pnpm-lock.yaml) 的许可、来源、哈希及脚本核对详见下文。 |
| `cleanWindowsBuild, uncachedExecution, tooling` | PASS | [构建入口](../../package.json) Windows 独立检出，冻结安装、Syncpack、类型检查及四目标无缓存构建，架构和集成直接执行。 |
| `ciLeastPrivilege` | PASS | [工作流策略](../../tests/architecture/workflow-policy.test.mjs) 三个 workflow 均声明 top-level `permissions`（仅 read）；action 全部 40 位 SHA 固定并带版本注记；checkout 不持久凭据；无 `pull_request_target`/secrets；CI 使用 `--frozen-lockfile`。 |
| `sharedRoots, sealedIsolation, validatorReferral` | PASS | [J04 B.1](../architecture/software/ENGINEERING.md) 公开路径对照见下文。已核明冲突和何时交回原 Validator，未变更或重验封存制品。 |
| `strictPeerConflict, catalogDrift` | PASS | [受控依赖配置](../../pnpm-workspace.yaml) 离线构造 peer 冲突与同版 literal 漂移，均被拒绝。 |
| `undeclaredImport` | PASS | [架构检查负例](../../tests/architecture/structure.test.mjs) 未声明导入被拒绝。 |
| `cacheEquivalence, affectedCoverage` | PASS | [共享输入](../../nx.json) 缓存命中和无缓存产物逐字节核对，补齐公共 fixture 的受影响范围。 |
| `browserLoading, browserUnavailable, browserCancel, browserUnsubscribe, browserIsolation` | PASS | [浏览器实际断言](../../tests/browser/foundation.spec.ts) 检查等待中、不可用、取消无旧结果、旧 SSE 已关闭及 A/B 切换隔离。 |
| `hostSingleton` | PASS | [宿主 Hook 探针](../../tests/host/fixtures/dsh-foundation-client.ts) 通过真实宿主 React 挂载和卸载。 |
| `buildDecision, importGuards` | PASS | [ESM 构建](../../scripts/build.mjs) 分开 Node 和浏览器输出。[架构反例](../../tests/architecture/structure.test.mjs) 校验真实导入、包出口、bundle 及反向越界。 |
| `browser, diagnostics` | PASS | [Playwright](../../tests/browser/foundation.spec.ts) 运行 React/Vite 夹具、切换主体、取消、关闭旧订阅。结合运行时失败和资源关闭探针。 |
| `host` | PASS | [Loader](../../tests/host/dsh-foundation.mjs) 与 [DSH Web](../../tests/host/dsh-client-foundation.mjs) 在真实宿主加载、鉴权、释放和卸载，受控测试路由仅绑定合成 A。 |
| `cacheInvalidation, regression` | PASS | [历史证据与适用回归](PROJECT-DESIGN-AUDIT.md) 核对锁、共享 schema、工作区与 TS 配置的四包 affected 结果。 |
| `ownership, ownerPorts` | PASS | [装配入口](../../packages/worknerve/src/composition/index.ts) 与下文分工。对未接通的 owner 执行拒绝路径。 |
| `independentOracle, independentHandover` | PASS | [外部消费者](../../verification/handover/m1-consumer.test.mjs) 按固定预期调用构建产物。独立检出和额外反例见复验记录。 |
| `omissionControl, originalEvidence, newEvidence, approvedDeferral` | PASS | [删项与证据错接测试](../../scripts/tests/design-coverage.test.mjs) 分开原证据、补证和已批准后置。删行、换 SHA、把当期项转为后置或以旧局部 PR 接受 #50 都阻断核对。 |
| `legacyOracle` | PASS | [冻结资产守卫](../../tests/architecture/frozen-assets.test.mjs) SIM03（12 checkpoint）与 SIM04 两份 `oracle.json` 的 LF 规范化摘要与守卫内独立钉定值一致，字段结构同时校验；报告仍引用固定 `e8a00f1` 原检出。 |
| `atlasP2Original` | PASS | [冻结资产守卫](../../tests/architecture/frozen-assets.test.mjs) Atlas 交接包 10 项摘要同时与硬编码期望值和 `SHA256SUMS.txt` 核对；原 P2 37 项 ID 与整表文本摘要一致，改文本即失败。 |
| `j05Evidence` | PASS | [J05 字段守卫](../../scripts/tests/m1-j05-evidence.test.mjs) 校验报告内 handover-only 记录的 `oracleRef@version`、fixture/clock/seed/barrier、prohibited outputs、cleanup/recovery 等字段；`implementationSHA` 必须是被复核的 M1 实现，`designBaseSHA` 必须解析到已评审的 `ENGINEERING` blob，`evidenceCommit` 必须等于 `Candidate`，全部 evidenceRef 必须在该提交上以 blob 存在。 |
| `desktop` | HANDOFF | [J04 B.0](../architecture/software/ENGINEERING.md) 与下方 12 月 11 日决定。维护者已准本轮用 DSH Web，DSH 集成方在交付 Electron 路径前验证桌面加载、身份传递和卸载。 |
| `deliveryFence, resume` | HANDOFF | [J04 B.0](../architecture/software/ENGINEERING.md) 由 Authorization、Transaction 与宿主交付端在 #49、H1/H2 验证实际事务、撤权和消费。#49 等独立验收及维护者明确恢复。 |
| `executorAfterABI, optionalTechnologies` | HANDOFF | [§12](../architecture/software/STRUCTURE.md) 由 Adapter 在 M3/M4 或另获授权时核验 ABI、H4 和隔离。各 DD 负责人在相应 M2/M3 H/DP 实证净收益后决定可选技术。 |
<!-- /M01 evidence -->

### 复验记录和适用范围

**独立复验环境。** Windows、Node 26.15.0、pnpm 12.27.0、TypeScript 7.0.2、Nx 24.1.1、Effect 4.2.0。DSH 采用 DeepSeek Harness 0.2.2-rc.5，内置 Node 24.21.0、Cordis 4.1.0。复现时仅在当前 PowerShell 进程为宿主命令指定已获准安装目录，测试使用隔离配置及合成数据。

```powershell
pnpm.cmd install --offline --frozen-lockfile
pnpm.cmd check:deps
pnpm.cmd typecheck
pnpm.cmd build --skip-nx-cache
pnpm.cmd test
pnpm.cmd typecheck:browser
pnpm.cmd test:browser
pnpm.cmd dev:harness
$env:WORKNERVE_DSH_DESKTOP_ROOT = 'D:\tools\dsh'
pnpm.cmd test:host
pnpm.cmd test:host:client
pnpm.cmd project:coverage
pnpm.cmd test:governance
```

- 产品复验从独立检出执行。无缓存构建 4/4，架构 25、集成 27、Vitest 18、交接 8、Playwright 1。Loader 依次报告 ACTIVE、RELEASED、UNLOADED。Web 通过宿主 React 与获准 Peer 显示 R-101，匿名 401，试图指定 B 返回 400，卸载后清除路由和挂载点。上述命令退出 0。离线安装复用现有 store。
- 独立仓储探针还确认子进程提交后未显式关闭，重开仍能读取，重复键或第二项约束错误使本批首条回滚。SQLite source_id 为 `2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76`。未模拟断电。receipt、业务表与 journal 归后续任务。
- 治理检查 40 项。使用 GitHub 只读事实和候选登记，#37 原范围获验，#50 开放，登记 1/2。分别在内存删去 #50、删阶段前置或改写 #50 的 loading/unavailable，均得到 partial、空百分比和未就绪。#54/#56 的真实合并事实无法接受整个 #50。即使构造全额登记，阶段退出仍为 unverified。交接核对会拒绝历史报告、缺项、错文件和错误 SHA。此机制检查结构与入口，原文语义、测试充分性和批准真实性仍由独立复核承担。
- 当前 CI 未推送运行。历史 [Windows 运行](https://github.com/LordVenatagon/dsh-worknerve/actions/runs/48739473228) 仅适用于 main。M1 不验证真实企业、生产 IPC、真实撤权交付、完整 P2、#10 或 M2 业务链。Electron 专项获准后置。

### 依赖与合流

- 本次沿用 esbuild 0.28.2 的独立 ESM 构建，分别选 Node / 浏览器平台，metafile 可回查依赖，现有宿主 loader 和 exports 均已实际加载。浏览器开发路径使用 Vite 8.2.4。当前没有需要另加 tsdown 的交付格式。支持范围限上述实测入口，宿主 ABI、导出布局或 Electron 路径变化时须复验。
- 依赖清单、lock 与主线一致，新增工作区严格 peer 约束。`pnpm -r licenses list --json` 158 项、9 类许可，`pnpm audit --json` 本次各严重级别均为零。单一 lock 的 5 个 importer、250 个解析均有 SHA-512，无自定义 tarball、Git 或目录来源。来源为 npm 公共 registry，`pnpm store status` 通过。精确允许 esbuild 0.28.2 的安装构建，禁用 Nx 24.1.1 的安装构建。
- 在 `1e4c686ce85e9dd5504dcbe943558fd00601dc24` 独立导出上，离线安装复用 159 包。将 React 从 catalog 换成相同版本字面量，Syncpack 以 NotUsingCatalog 拒绝。临时注入一个 workspace 包，要求 React 18.0.0，现有为 19.3.1。运行 `pnpm install --offline --no-frozen-lockfile --config.auto-install-peers=false`，实际以 ERR_PNPM_PEER_DEP_ISSUES 退出 1。要求改回 19.3.1 后同命令与冻结安装均退出 0。实验未改项目 lock。
- 同一临时导出冷热缓存分别命中 0/4、4/4。删去生成图可从缓存恢复，11 个生成文件的 SHA-256 与禁缓存构建相同。分别扰动 schema、lock、workspace、tsconfig、构建脚本，均从 0/4 命中重建。该版共享 fixture 的 affected 结果却为空。最终候选补入该输入，[新增回归](../../tests/architecture/structure.test.mjs) 逐个调用 Nx 核验 fixture、schema、catalog、lock 与 TS 配置均选中四个目标。
- [#21](https://github.com/LordVenatagon/dsh-worknerve/pull/21) 已关闭且未合并，公开 head 为 `8ed5a04f`。20 个公开路径涉及根 package.json、pnpm-lock.yaml、tsconfig.json 与原 sim03.yml。[#10](https://github.com/LordVenatagon/dsh-worknerve/issues/10) 已关闭。没有读取封存资产。未来若获合流授权，由单一整合人处理根配置及重新解析 lock，凡影响 ABI、运行环境或独立证据的变动交原 Validator 判定是否重验。
- contracts 管结构、协议和 View DTO，core 依赖 contracts 并通过唯一 composition 装配运行时、授权、Context 及基础设施。未接通的 Data、Transaction、Reactive 留给 K 轨，Integration、Adapter、Evolution、Perception 留给 B 轨，Binding 留给 X 轨，当前探针显式返回不可用。presentation 只消费契约，dsh-plugin 分开 backend 与 client。后续共享目录仍须按实际任务认领并串行整合。发生回退时保留原 #37 验收，撤回受影响的补证并使用前一个固定制品复现，不能继承本次通过结论。

## 修复前的主线记录

**2026-12-13 修复前的主线复核未通过。** [全项目对账与可复现反例](PROJECT-DESIGN-AUDIT.md) 补充主线实跑、关闭与版本号错误、合成连接及仓储缺口。DSH Web 与 Loader 在隔离环境复跑通过。#37 原范围验收保留，#49 仍暂停。

**2026-12-12 复核结论：阶段退出受阻。** #54 和 #56 已合入主线。当前可复跑合成消费、运行时和浏览器验证。项目存储接口仍缺最小事务的接手证据，驱动回滚测试只覆盖驱动。见[本次复跑](#2026-12-12--主线合成接手复跑)和[剩余证据](#阶段决定所需的剩余证据)。M2 保持暂停。

## 2026-12-11 · #56 合入前的历史交接

**本轮 #50 本地验收通过。维护者确认以 DSH Web 的独立复跑作为宿主验收依据，Electron 桌面验证后置。M2 继续暂停。**

| 你需要判断的事 | 当前状态 |
| --- | --- |
| 主线已经有什么？ | #37 原有的工程骨架已验收。#50 的第一部分，也就是 rc.2 数据校验，已由 #54 合入主线。 [原验收 #47](https://github.com/LordVenatagon/dsh-worknerve/pull/47) · [校验器 #54](https://github.com/LordVenatagon/dsh-worknerve/pull/54) |
| 这次实际做成了什么？ | 本地代码能启动、取消、释放和恢复运行资源。真实 SQLite 经过事务回滚和进程退出后的恢复测试。Chrome 里 A 只能看到 R-101，B 只能看到 R-102。真实 DSH Web 已加载 WorkNerve 前后端，授权请求取得 R-101，匿名请求被拒绝，卸载同时清理界面和后端。 |
| #50 现在是什么状态？ | 本地候选已按本轮范围通过。GitHub 上的 #50 尚待交付登记。Electron 桌面专属验证为维护者批准后置。 |
| 成果放在哪里？能否从 GitHub 接手？ | 从任务分支 `codex/m1-foundation-coverage-local-current` 接手。本轮验证基准为 `904209d`，候选提交以该分支记录为准。 [任务分支](https://github.com/LordVenatagon/dsh-worknerve/tree/codex/m1-foundation-coverage-local-current) |
| 现在需要做决定吗？ | 当前按要求暂停。M2 的恢复条件是 #50 完成适用的独立验收并获得维护者明确恢复指令。 [#50](https://github.com/LordVenatagon/dsh-worknerve/issues/50) · [M2 #49](https://github.com/LordVenatagon/dsh-worknerve/issues/49) |

## 本轮验收决定

2026-12-11 维护者确认，本轮采用 DSH Web 的真实前后端装配及独立复跑作为 #50 宿主验收依据。Electron 与 Web 共用 DSH 的 Web 客户端，桌面专属载入、身份传递和卸载在需要交付 Electron 路径时另验。

**通过**

- 独立 Chrome 演示。合成用户 A 只见 R-101，B 只见 R-102，切换身份、取消和退订均通过。
- DSH Web 实际宿主。使用 DSH 0.2.2-rc.5 随附的 CLI、Cordis 和 Web 前端。受管模块经真实加载器装载，在 DSH 的 React renderer 内运行 hooks。持本地启动凭证的浏览器经 Connection 验证后调用 WorkNerve 后端，显示 R-101；匿名请求返回 401，URL 尝试切换身份返回 400。用 Loader 移除测试插件后，界面槽位、React effect 和后端资源均被清理，原请求路径停止交付探针数据。

**批准后置**

- Electron 桌面壳独有的载入、身份传递和卸载仍未运行。由 J04 的宿主工作轨在需要交付 Electron 路径时承接，届时使用获准且已进入工作区的桌面测试会话；完整撤权排序和不可逆交付仍归原 H2 和后续阶段门禁。探针把获准连接固定当作合成主体 A，并未验证两个宿主身份到业务主体的绑定。 [J04/J05](../architecture/software/ENGINEERING.md) · [DSH 桌面载入说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.md)

已用全局 Chrome DevTools MCP 1.16.0 实跑独立 Chrome A/B 页面，并连接了 DSH Web 探针页面，确认组件挂载和认证读取。回归脚本使用现有 Playwright，可单独复跑。 独立上下文复跑双端用例通过，包含卸载后停止交付数据的断言，Session ID 为 Unknown。临时包带有 DSH 需要的客户端声明，WorkNerve 现有 ESM 入口继续供常规消费者使用。

## 接手查证

记录日期 2026-12-11，Asia/Shanghai。初始任务基准 `13956f942f7db2dae702920339577e55634f415e`。在 #54 合入后，最终验证从 `904209d58216bed1394c59bf2f561942952a1f8f` 新建干净 Windows 工作树，逐文件复制未提交候选。#51 已合入现行覆盖要求，#55 的开放修订只作追溯参考。 [#51](https://github.com/LordVenatagon/dsh-worknerve/pull/51) · [#55](https://github.com/LordVenatagon/dsh-worknerve/pull/55)

| 检查项 | 结果与证据 |
| --- | --- |
| 工程基线和依赖边界 | **Pass**。单一 catalog/lock、Nx 和 Syncpack。四包无缓存构建、23 个源码模块、42 条依赖边和七个公开构建入口。后端沿用 esbuild 的 ESM、静态入口和 metafile 门禁；浏览器由 Vite/Rolldown 构建。违规 SQLite 导入、浏览器导入可信 codec、移除或更改 canonical 资产均被拒绝。 [架构回归](../../tests/architecture/structure.test.mjs) |
| rc.2 数据输入 | **Pass**。`decodeBackendSnapshot` 复用 #54 的 schema 和 Ajv 8.18.0、ajv-formats 3.0.1。实际校验合法输入、非法字段和版本、越界 revision 与错误的命名空间、工作区或访问周期。失败返回 `invalid-data` 或 `forbidden`。原 schema SHA-256 为 `711dc82b546c6670696f68164b25fd9487cb3cef07bf2bcdac9769a428c93ea2`。 [协议验收用例](../../tests/foundation/canonical.test.ts) |
| 运行资源与存储 | **Pass**。`createManagedBackendRuntime` 用 Effect 4.2.0 Scope/Layer 管理运行代，验证并发启动、取消、启动失败恢复、关停和旧句柄失效。Node 26.15.0 实际使用 SQLite 3.54.1，验证 WAL、约束失败回滚、未提交进程退出后重开，以及资源关闭。SQLite source ID 为 `2026-10-16 14:45:20 555e07ef33f69a0957d24d8e555b702464a131d6f1607f4c3c1e4551e8e6ca76`。 [运行时和存储测试](../../tests/foundation/runtime.test.ts) |
| 浏览器和 DSH | **Pass，限独立浏览器和 DSH Web 宿主**。React 19.3.1、Vite 8.2.4、Playwright 1.65.2、Chrome 158.0.8127.38。浏览器还验证了加载状态、切换身份清空旧结果，以及无权限与记录不存在都返回不可用。DSH 0.2.2-rc.5 在一次性测试 profile 中真实装配客户端与后端，宿主运行在 Node 24.21.0 / Cordis 4.1.0。 [浏览器用例](../../tests/browser/foundation.spec.ts) · [后端探针](../../tests/host/dsh-foundation.mjs) · [双端探针](../../tests/host/dsh-client-foundation.mjs) |
| Electron 桌面 | **Not Run，批准后置**。本轮宿主验收采用 DSH Web。完整 read unit、九集合 Delta、原子写入、完整 Atlas、生产执行器和真实企业接入沿原阶段门禁。 [#50 验收条件](https://github.com/LordVenatagon/dsh-worknerve/issues/50) |

### 复验命令

最终环境为 Windows PowerShell、Node 26.15.0、pnpm 12.27.0。以下命令的实际退出码均为 0。

| 命令 | 实际结果 |
| --- | --- |
| `pnpm install --frozen-lockfile --ignore-scripts` | 锁定安装及供应链策略通过 |
| `pnpm check:deps`、`pnpm peers check` | catalog 与 peer 检查通过 |
| `pnpm typecheck`、`pnpm typecheck:browser` | 两套类型检查通过 |
| `pnpm build --skip-nx-cache` | 4/4，运行时设置 `NX_DAEMON=false`、`NX_NO_CLOUD=true` |
| `pnpm test` | 23 项架构、15 项集成、16 项基础全部通过 |
| `pnpm build:browser`、`pnpm test:browser` | 浏览器构建通过，真实 Chrome 1/1 |
| `node tests/harness/main.mjs` | A 返回 R-101，B 返回 R-102 |
| `pnpm test:host` | `WORKNERVE_DSH_DESKTOP_ROOT` 指向获准本机安装后，探针返回 ACTIVE、RELEASED、UNLOADED |
| `pnpm test:host:client` | DSH Web 双端装配、宿主认证读、拒绝匿名请求、Loader 卸载和资源释放通过 |
| `node --test scripts/tests/engineering-snapshot.test.mjs` | 11/11 |
| `pnpm audit --json`、`pnpm -r licenses list --json` | 审计各严重级别 0，158 个许可条目均有 SPDX 分类 |
| `git diff --check` | 通过 |

测试结束后 4177 端口无监听，DSH 隔离配置目录无残留。初版和中间验证工作树的清理命令被宿主策略拦截，两处仍保留。

## 2026-12-12 · 主线合成接手复跑

验证者为未参与 M1 实现的 Sol 会话，独立推导预期并执行本地复跑。本节记录接手证据，正式验收与签发另行处理。使用 `git clone --local --no-hardlinks --no-checkout` 创建隔离检出并 detached 到主线 `1630f193e9b77d0bbac872bb9c5297efa9617196`。Windows x64（10.0.26300.0）、PowerShell、Node 26.15.0、pnpm 12.27.0、SQLite 3.54.1、Playwright 1.65.2、Chrome 158.0.8127.38。结束时隔离检出的工作树干净。

从 J04 §6.6.2 的独立预期验证，新消费者通过包的 Node codec、backend 和 client 入口接入。可信调用方为 envelope 提供 namespace、workspace 和 epoch，为 ViewClient 绑定合成主体。A 仅见 R-101，B 仅见 R-102。越权和目标不存在的查询结果一致，候选请求附带的主体不影响身份绑定，UI 退订后仍可读取。反例覆盖旧 epoch、错 workspace、非法 relation、非法 JSON、未证覆盖、未知能力、队列取消、启动失败回收、并发关闭和重启后旧句柄失效。首次手写 envelope 缺少四个必需集合。冻结 schema 正确拒绝，更正探针输入后通过。 [J04/J05](../architecture/software/ENGINEERING.md) · [消费者探针](../../verification/handover/m1-consumer.test.mjs)

在仓库根目录执行。设置 `NX_DAEMON=false`、`NX_NO_CLOUD=true` 后进行构建。表中的 `pnpm` 命令在 PowerShell 使用 `pnpm.cmd`。

| 命令 | 结果 |
| --- | --- |
| `pnpm install --frozen-lockfile` | **PASS**，退出码 0，锁文件未变 |
| `pnpm check:deps`、`pnpm typecheck`、`pnpm build --skip-nx-cache` | **PASS**，均退出码 0，四包无缓存构建 |
| `pnpm test` | **PASS**，退出码 0，23 项架构、15 项集成、16 项基础 |
| `pnpm typecheck:browser`、`pnpm build:browser`、`pnpm test:browser` | **PASS**，均退出码 0，Chrome 1/1 |
| `node tests/harness/main.mjs` | **PASS**，退出码 0，合成 A/B 展示通过 |
| `node --test verification/handover/m1-consumer.test.mjs` | **PASS**，退出码 0，独立探针 3/3 |
| `node --test verification/handover/m1-unsafe-revision.test.mjs` | **PASS**，退出码 0，backend wire 断言通过。结构 codec 的处理结果仅作诊断 |

两份探针以独立命令执行，在锁定检出的 `.git/` 内用归档的相同文件实跑。最初的探索探针退出码为 1。backend wire 断言通过，结构 codec 同样拒绝超限的试验假设失败。最终归档探针仅断言 backend wire 拒绝，结构 codec 的诊断允许未来收紧。探针使用两个不同的 wire revision `9007199254740992` 和 `9007199254740993`，后者在 `JSON.parse` 后舍入到前者。接受已解析对象的 `@worknerve/contracts/protocol` 按冻结 schema 校验整数和可信 scope，两次均返回成功。接收原始 JSON 的 `decodeBackendSnapshot` 经 composition 显式检查 `Number.isSafeInteger`，两次均返回 `invalid-data`。 [超限反例](../../verification/handover/m1-unsafe-revision.test.mjs) · [结构 codec](../../packages/contracts/src/protocol.ts) · [backend 入口](../../packages/dsh-plugin/src/backend/index.ts) · [wire 校验实现](../../packages/worknerve/src/composition/index.ts)

J04 §6.6.2 和 #50 要求复用唯一 rc.2 schema、Ajv codec、适用 Result/Failure 及真实正反例。#54 明确把 Node `contracts/protocol` 的交付承诺限定为结构验证和可信 scope 对照。DD01 的 revision 安全整数与超限负例约束在对外基线及原子提交/兼容设计中适用。实际交付的 backend wire 路径拒绝超限。本反例暴露把结构 codec 成功当成完整 wire 接纳的接手风险。当前证据无法认定任意未来消费者均已实现 revision 门禁，也未找到 #50 或 #54 要求结构 codec 与 wire 入口对超限输入提供相同保证的验收条款。对这次合成接手，已验证的 wire 路径通过，结构层假设失败作为边界证据保留，不据此判定 M1 交付阻塞。 [J04/J05](../architecture/software/ENGINEERING.md) · [DD01](../architecture/software/KERNELS.md) · [#50](https://github.com/LordVenatagon/dsh-worknerve/issues/50) · [#54](https://github.com/LordVenatagon/dsh-worknerve/pull/54)

锁定提交 `1630f193e9b77d0bbac872bb9c5297efa9617196` 检出时，中英文根 README 的安装示例仍使用 `--no-frozen-lockfile --ignore-scripts` 并省略构建，文档导航仍描述 lock 未生成，DSH 包 README 仍描述仅有结构探针的阶段。此次采用了锁定提交中的 Windows CI 入口。 [该提交的中文 README](https://github.com/LordVenatagon/dsh-worknerve/blob/1630f193e9b77d0bbac872bb9c5297efa9617196/README.md) · [该提交的文档导航](https://github.com/LordVenatagon/dsh-worknerve/blob/1630f193e9b77d0bbac872bb9c5297efa9617196/docs/README.md) · [Windows CI](../../.github/workflows/foundation.yml)

**NOT RUN** 本次仅复跑合成接手，真实 DSH Web 和 Electron 未复跑。独立许可清单、依赖审计和历史 SIM03/04 固定检出也未复跑。企业、完整 Atlas、M2 及 #10 封存验收不属于本次范围。

### 阶段决定所需的剩余证据

按 J04 B.0/B.1 与 #50 对账，以下证据绑定主线 `1630f193e9b77d0bbac872bb9c5297efa9617196` 或标明历史来源。合成接手通过可用于独立覆盖核对。阶段退出仍要求逐项判定原证据、新证据和经维护者批准的后置，并证明遗漏当期必需项会阻止退出。 [J04/J05](../architecture/software/ENGINEERING.md) · [§12](../architecture/software/STRUCTURE.md#12-综合技术栈收敛sw-02030405-的共同输入proposed2026-12-08) · [#50](https://github.com/LordVenatagon/dsh-worknerve/issues/50)

| 领域 | 阶段决定需要核对的证据 |
| --- | --- |
| 工具链、供应链与构建替代 | 锁定 Windows 安装、单一 catalog/lock、类型检查和无缓存构建已复跑。许可、peer 与供应链审计沿用上文历史记录。esbuild ESM、metafile 和 Vite/Rolldown 的实际效果已有证据。阶段记录仍需明确接受 esbuild 替代的理由与真实 loader/exports 兼容边界。 [#37 骨架证据](WN-M01-FOUNDATION.md) · [#56](https://github.com/LordVenatagon/dsh-worknerve/pull/56) |
| 包、owner 与架构门禁 | 四包、六域四内核、实际依赖图和 23 项架构用例已复跑，包含浏览器触及 Node codec 和越界导入。B.1 的交接记录仍需汇总模块 owner、入口、依赖、尚未实现和下一步归属，包声明可用作线索。 [架构回归](../../tests/architecture/structure.test.mjs) · [包入口](../../packages/) |
| 受信身份与 ViewClient | 合成主体 A/B、最小投影、拒绝与不存在不可区分、取消、退订和重启后旧句柄拒绝已复跑。原 DSH Web 探针验证认证连接映射到合成 A。阶段记录仍需标明现有 scope 校验 owner 和实际入口。完整 proof/fence/guard 检查、事务内授权与撤权交付由暂停的 #49 及原 DD02/H2 门禁承接。 [消费者探针](../../verification/handover/m1-consumer.test.mjs) · [#49](https://github.com/LordVenatagon/dsh-worknerve/issues/49) |
| Canonical 协议 | 冻结 rc.2 hash 与 Ajv 结构/scope 正反例已复跑，backend wire 的错误映射和超限拒绝通过。完整 read unit、九集合 Delta 和 DP01 兼容矩阵按原后续门禁。 [#54](https://github.com/LordVenatagon/dsh-worknerve/pull/54) · [基础协议测试](../../tests/foundation/canonical.test.ts) |
| Effect 资源与故障恢复 | 已运行实际 Scope/Layer、资源取得失败后回收和重试、取消、并发关停与代际失效。运行层采用证据可用，高级 tracing 按需评估。 [运行测试](../../tests/foundation/runtime.test.ts) |
| SQLite 与窄 repository | **当期缺口（已由 #58 补齐，见文首 2026-12-14 复验节）。** B.0 将窄 repository 列入当期交付，#50 静态复查明确要求补证。现有生产入口只提供 SQLite WAL/version/source ID 和 `close`，没有窄 typed repository 的持久操作。rollback 和异常退出后的重开由测试直接调用 `node:sqlite`，已证明驱动行为，仍缺通过该 repository 边界的最小持久操作及失败回滚实证，或维护者明确批准后置。完整事实、receipt 和 journal 留在 M2，Effect SQL 仅在收益实证后采用。 [#50 静态复查](https://github.com/LordVenatagon/dsh-worknerve/issues/50#issuecomment-7611955586) · [SQLite owner](../../packages/worknerve/src/infrastructure/sqlite-foundation.ts) · [运行测试](../../tests/foundation/runtime.test.ts) |
| 前端、测试与诊断 | React/Vite 的 Chrome 合成用例、Node Test/Vitest 与基础关闭和错误结果已复跑。完整 Atlas、虚拟化、主 renderer 和高级诊断由 H5/DD09 等原门禁承接。 [浏览器用例](../../tests/browser/foundation.spec.ts) |
| DSH 宿主 | #56 和上文保留真实 DSH Web 装载、宿主 React、认证与卸载实证。该次独立 Web 复跑 Session ID 为 Unknown，本次合成复跑没有补做宿主实证。Electron 经维护者批准后置，对当前 Web 范围无阻塞。生产 IPC、真实主体绑定和撤权交付仍按原 H1/H2 验证。 [#56](https://github.com/LordVenatagon/dsh-worknerve/pull/56) |
| 历史证据、封存边界和后置项 | #37 原六项及 SIM03/04 固定检出证据可追溯，本次未重跑历史检出。B.1 仍需在交付记录核对适用旧回归、公开共享根冲突和 #10 不受影响证据。#10 exact ABI/H4、SDK/executor 和真实平台保持原授权门禁。TanStack DB、XState、React Aria/Radix、OTel 等按原责任和触发条件评估，属于非当期强制项。 [#37 骨架证据](WN-M01-FOUNDATION.md) · [SIM03/04 历史入口](../../verification/legacy/sim03-04/README.md) |
| 独立验收与责任登记 | #50 仍 OPEN，查询时未登记 assignee。Sol 合成接手提供非实施方证据。正式阶段决定仍缺逐项验收签发、指定共享 integrator、当前未满足项的结论和必需项遗漏会阻断退出的反证记录。#56 合并、历史 Web 实跑与本节复验各有对应证据，M2 恢复仍需维护者明确指令。 [#50](https://github.com/LordVenatagon/dsh-worknerve/issues/50) · [#56](https://github.com/LordVenatagon/dsh-worknerve/pull/56) |
