# WorkNerve #60 · M3 九集合 Delta 的兼容解码、原子应用与回执 · 实施与自测报告

## 任务、授权、基准与候选状态

- 任务：`WN-M3-C08-DELTA` / [#60](https://github.com/LordVenatagon/dsh-worknerve/issues/60)，父目标 [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2)；intake：[issue #60 comment 7722468363](https://github.com/LordVenatagon/dsh-worknerve/issues/60#issuecomment-7722468363)。执行身份：协调者 `lead` 委派的独立实施会话 `delta-apply-implementer`，尝试 `m3-c08-delta-01`，单一实施写入线。
- 授权：[常设阶段接续 WN-STAGE-CONTINUE-20261215-r1](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7719924098) 与连续交付规则 PR #87。真实企业/凭据、封存 #10/PR #21、真实宿主/外网、发布/部署、订阅传输、阶段/产品验收不在范围；仅使用公开冻结资产和合成数据。
- 起始基准：`main` = `a6399cedb292c9bc72f6a0acb37ec861e17f3bfe`（clean；#61 PR #86、#62 PR #88、#64 PR #89 已交付）；分支 `codex/m3-c08-delta`；工作区 `D:\itemPerson\dsh-worknerve`。开工、首版实施、独立复核整改与最终验证时间均在 SGT 02:00–20:00 窗口内（首版约 11:36–11:57 SGT；复核整改自 12:05 SGT 起至交付）。
- 提交记录：首版实现/测试/fixture `de927997f61b775839023544bc3b49cf64086347`；首版报告 `1c73d0ed2ae4a39ec6f826c8444b66ec2a7e15b2`；本次复核整改实现/测试/README `e069d60a280398b1f9122225f974b8b82d73280c`；本报告随后提交。**最终候选 head = 包含本报告的 `codex/m3-c08-delta` 提交**（精确 SHA 以推送回执与草稿 PR #90 head 为准，未合入 main）。
- 首轮独立复核：绑定首版 head `1c73d0ed2ae4a39ec6f826c8444b66ec2a7e15b2`，结论 **NEEDS_REVISION**；阻断项仅 **F-01 Medium**（微秒级时间精度被 `Date.parse` 截断、year 0000/边界）与 **F-02 Low**（UTF-8 bytes 静默剥离 BOM）；整体架构、九集合键向量、授权→回执→基线、SQLite 原子回滚、代际与回归（新 30、集成 301、架构/类型）通过。本次已按 F-01/F-02 修复并补充回归与变异，**复核后的独立复验仍待未参与实施的新上下文执行**。
- 状态：`review-ready`（仅实施方整改与自测；本报告不签发 PASS、独立验收、M3 阶段验收或产品验收）。

## 独立复核记录与整改（F-01 / F-02）

- **F-01 Medium（时间精度与边界）——已整改**：
  - 原缺陷：`timeValue`/`timeOrder` 使用 `Date.parse`（毫秒精度），`start=2026-12-15T03:00:00.000900Z`、`end=2026-12-15T03:00:00.000100Z` 被截断为相等而通过并真实落库；`Ajv/ajv-formats` 还接受 `0000-01-01` 日期/instant、闰秒 60 等，与公开参考 `validate.py` 的 `datetime.fromisoformat`（保留微秒、year≥1）不一致。
  - 修复：移除 `Date.parse` 与 `ajv-formats` 的宽松 date/date-time；在 `packages/contracts/src/delta.ts` 实现 `parseExactInstant`、`compareExactInstants`、`validCalendarDate`、`daysFromCivil`，用 BigInt 精确 UTC 秒 + 任意长度小数位（不截断，覆盖微秒/纳秒及更细）比较；按 Gregorian 日历校验 year 0001–9999、闰年、月/日/时/分/秒，拒绝 year 0000、闰秒 60、hour 24、无效日历日与越界偏移；规范化时区偏移（`Z/z`、`±HH`、`±HHMM`、`±HH:MM`，偏移小时≤23、分钟≤59）；`date`/`date-time` 两个冻结 schema format 改用同一精确校验器；`validateSnapshotSemantics` 现在先按公开 `validate_snapshot` 同顺序校验冻结 Snapshot schema（含精确格式）再做上下文闭合校验。
  - 反例核实（见新增回归）：同一亚毫秒反转现在 `validateSnapshotSemantics → {ok:false,error:'reversed temporal bounds'}`、`decodeAuthorizedSnapshot → {ok:false,failure:'invalid-snapshot'}`、`decodeDelta` schema 通过但 `stageDeltaSnapshot → {ok:false,reason:'invalid-result',detail:'reversed temporal bounds'}`、`decideDeltaSubmission → {status:'rejected',reason:'invalid-result'}`；真实 store `apply` 返回 `{status:'rejected',reason:'invalid-result'}`，原始 SQLite stream/snapshot hash/receipts/grants/handles/seen epochs 与 `read(handle)` 前后完全不变、不产生 receipt；year 0000/闰秒/越界偏移在解码/记录层 `invalid-schema`/`invalid-record` 或 store 拒绝且零更新。合法微秒/纳秒前进、等值、跨时区（含 `+0800`/`+08`）、year 0001/9999 边界、闰日 2024-02-29 等正例通过并可在 store 真实落库保持原字符串。同一精确检查覆盖 `assertions.validTime`、`events.occurredAt`（interval/uncertain）与实体 `startedAt/endedAt`。
- **F-02 Low（UTF-8 BOM）——已整改**：
  - 原缺陷：bytes 路径 `new TextDecoder('utf-8',{fatal:true})` 默认剥离前导 `EF BB BF`，与 string 路径拒绝 `\ufeff...` 不一致，导致 BOM Snapshot/Delta 被接受且摘要含 BOM 精确字节。
  - 修复：`decodeWireText` 的 bytes 解码显式 `ignoreBOM: true`，保留前导 U+FEFF 交给同一严格 JSON 解析器，从而与 string 路径一致返回 `{ok:false,failure:'invalid-json'}`；不会静默剥离 BOM，也不改变合法无 BOM bytes 的摘要绑定。字符串内部（非文档开头）的 U+FEFF 作为合法 Unicode scalar 保留。
  - 反例核实（见新增回归）：Delta/Snapshot 的 string 与 UTF-8 bytes BOM 在 `decodeDelta`/`decodeAuthorizedSnapshot` 均 `invalid-json`；真实 store `initialize` BOM Snapshot bytes/string 返回 `{status:'invalid',reason:'invalid-json'}` 且不建流；`reset` BOM Snapshot 返回 `{status:'invalid',reason:'invalid-json'}` 且原 epoch/流不变；`apply` BOM Delta bytes/string 返回 `{status:'rejected',reason:'invalid-json'}` 且不落库、不产生 receipt、不错误 replay/conflict。相同无 BOM bytes 仍正常 `initialize`/`apply`（`applied`、receipt 向量一致、精确 replay 幂等）；去 BOM 的合法提交不会与 BOM 输入冲突或被其污染。
- **非阻断备注（已补充文档）**：`stageDeltaSnapshot` 是 decode 后的受信 staging 入口，接受已验证的领域对象；已在 `delta.ts` JSDoc、`packages/contracts/README.md` 与本报告明确不可把手工对象当作 wire 绕过严格字节解析/摘要/回执；现有公共 `decodeDelta`/`decodeAuthorizedSnapshot` → `decideDeltaSubmission` → store 路径无可绕过入口。
- 整改未改变九集合键、摘要/回执公式、wire 字段、冻结资产、既有 Snapshot/M2 行为或授权/回执顺序；只收紧时间格式/比较与字节 BOM 处理。

## 原目标与验收逐项自测

| #60 原验收 | 实现落点 | 自测证据（本地合成） |
| --- | --- | --- |
| 按独立字面预期核对九集合各自 put/remove、Unicode 和联合删除 | `packages/contracts/src/delta.ts`：`encodeLogicalKey`/`logicalKeyOf`/`decodeLogicalKey`、`stageDeltaSnapshot`；`tests/fixtures/delta.mjs` 的 `baseSnapshot`/`afterSnapshot` 为逐字段字面预期 | `delta-apply.test.mjs`：全量 7→10 批与 `afterSnapshot()` `deepEqual`；18 个单集合 put/remove 场景逐集合比较前/后键集合；NFC `é` 与 NFD `e\u0301` 同批共存且只删 NFC 保留 NFD；9 个集合各含 put 与 remove 的联合批次通过；单删被引用实体失败、同批删实体+关联记录通过 |
| 7→10 可跳号，沿用原 Snapshot 时间 | `stageDeltaSnapshot` 允许 `revision > baseRevision` 非 +1；只改 `revision` 与九集合，保留 `generatedAt`；store 的 `delta_stream.generated_at` 只在 initialize/reset 写入 | `delta-apply` 7→10 `generatedAt` 仍 `t0`；7→9 通过；`delta-store` 7→10→12 后 `baselineGeneratedAt` 与快照 `generatedAt` 仍 `t0`；仅 epoch-2 reset 后变为 `t1` |
| 先验当前授权，再查同流同摘要回执，新写才比较基线 | `decideDeltaSubmission` 首先调用可信 `authorize()`（抛错 fail closed），其后才解析 wire；流/协议/codec/epoch 核验后才查回执；回执未命中才比较 `baseRevision`；SQLite `apply` 在 `BEGIN IMMEDIATE` 内先验证持久 handle/grant/streamGeneration | `delta-apply`：撤权/抛错时即便 wire 畸形或已有精确回执也返回 `unauthorized`，且回调只调用一次；`delta-store`：revoke 后精确重放旧提交返回 `unauthorized`，不泄露旧回执 |
| 丢回执重放无二次效果 | 同流精确 `commitId`+同精确字节摘要返回原持久回执 `replayed`，不进入基线/staging/写入；同 ID 异摘要/异字节 `conflict`；后续 revision 不回退 | `delta-store`：首次 `applied` 后精确重试 `replayed`，原始 SQLite 状态逐列相同、回执仍 1 条；推进到 12 后重放 7→10 返回原回执且 `currentRevision=12`、状态仍 12；空白/键序不同的同语义 wire 同 ID 被判 `conflict` |
| 残留悬空引用、重复键、同 ID 异摘要、超安全整数、错基线和旧 epoch 均不得部分更新 | 严格 JSON 解析（重复属性/孤立 surrogate/非法 UTF-8/精度与非安全整数）；Ajv 冻结 Delta/记录/Snapshot schema；`stageDeltaSnapshot` 先在逻辑键 Map 上整批合并，再整份结果校验 `validateSnapshotSemantics`；任一失败 rollback 且不推进回执/修订 | `delta-codec` 逐项负例断言精确失败类别；`delta-apply` 悬空引用、半删除、重复键、错基线、非法事件到达、remove 语义等失败；`delta-store` 29 个负例每个都断言 `apply` 返回预期状态且原始 SQLite（stream/revision/snapshot hash/receipts/grants/handles/seen epochs）与 `read(handle)` 前后完全不变 |
| 旧编码不混流，无法证明兼容时仅重取新授权快照 | 只接受 C08 紧凑 JSON 字符串元组；嵌套 resolution 元组、裸 id/key、空白/转义非规范键均 `invalid-key`，决策映射为 `resnapshot{codec-mismatch}`；可信流 codec/协议旧值同样 `resnapshot`；store reset 要求从未使用的新 epoch + 完整闭合新授权 Snapshot | `delta-codec` 的 legacy/non-canonical key 负例；`delta-apply` 旧嵌套 resolution 键、旧流 codec/协议返回 `resnapshot`；`delta-store` 旧 epoch wire 在回执查询前返回 `resnapshot{epoch-mismatch}`；reset 拒绝复用 epoch-1/当前 epoch-2/无效快照，旧 handle 永不复活 |
| 跨实现键向量、前后集合与回执差分、消费者兼容清单 | `tests/fixtures/delta-vectors.json`（18 个键向量字面预期、digest/receipt 向量、前后键集合与回执差分）；`tests/fixtures/delta.mjs`；本报告兼容清单 | 18/18 键向量与 Python 3.10.10 `json.dumps(..., ensure_ascii=False, separators=(',',':'))` 独立一致；digest/receipt 与独立 `node:crypto` 计算及字面向量一致；前后集合/回执差分测试逐项断言 |
| 未验证路径维持 Snapshot | 未改动 #61/#62/#64 与 R-101 M2 语义；现有 Context/ViewClient 仍只走 Snapshot/invalidation；Delta 为独立 Node 入口与可选 `deltaDatabasePath` 窄 owner | 全集成 306/306（含原 271 + 新 35）通过；foundation 18/18、handover 8/8、architecture 36/36、governance 49/49、harness 通过 |

## 设计对应（DD01 §6 DP-01 / C08 §4 / XCON-28/29 / J03 / J04–J05 M3）

- **九集合键**：沿用 C08 §4 表：entities `[namespaceId,type,id]`；relations/bindings/evidence/assertions/events `[id]`；resolutions `[subject.namespaceId,subject.type,subject.id,property]` 扁平四元组；capabilities `[key]`；coverage `[sourceInstanceId,scope]`。只接受非空合法 Unicode scalar 字符串，固定字段顺序、紧凑 JSON、无 Unicode 归一化、无 trim/case folding、无数字/null coercion；字符串 `"null"` 是合法分量，实际 `null` 拒绝。旧历史 `exchange.py` 的嵌套 resolution、裸 id/key 与强制 +1 仅保留为只读参考，不进入新流。
- **逻辑流身份**：可信内部类型 `DeltaStreamIdentity{streamId,viewId,lineageId,namespaceId,workspaceId,accessEpoch,protocolVersion,codec}` 由 owner/caller 提供，**不是** rc.2 wire 字段；wire 仅使用冻结 Delta 字段 `protocolVersion/namespaceId/workspaceId/accessEpoch/baseRevision/revision/commitId/cause/mutations`。回执按完整逻辑流（含 epoch、codec、lineage）限定；不同流同 commitId 互相独立。
- **摘要与回执身份（版本化精确字节契约）**：`deltaDigest = "sha256:" + hex(SHA256(UTF8("worknerve.delta.submission/v1\n") || exactWireUTF8Bytes))`；原始 string（须为合法 scalar 文本）或 UTF-8 bytes 均可，摘要绑定原始精确字节，不做对象序列化。`receiptId = "dr1:" + hex(SHA256(UTF8("worknerve.delta.receipt/v1\n") || UTF8(JSON.stringify([streamId,viewId,lineageId,namespaceId,workspaceId,accessEpoch,protocolVersion,codec,commitId,digest,baseRevision,revision]))))`。回执持久包含 receiptId、完整流字段、commitId、digest、baseRevision、revision。该命名方案是当前模块公开并测试的本地精确字节契约；若后续真实传输不能保留精确字节，须按 P01 另走规范序列化 ADR，不能任意 `JSON.stringify` 语义对象替代。
- **修订与时间**：`baseRevision` 必须等于当前；`revision` 为安全整数严格大于 base（允许跳号）；冻结 Delta 无 `generatedAt`，增量只更新九集合与 revision，最近实际 Snapshot 的 `generatedAt` 作为基线时间保留；只有真实新授权 Snapshot 的 initialize/reset 才更新基线时间。本地接收/存储时刻不写入业务或 Snapshot 时间。时间比较使用精确 UTC 秒（BigInt）+ 任意精度小数秒，不做浮点/毫秒截断；`date`/`date-time` 采用严格日历/偏移校验（year 0001–9999，有效 Gregorian 日期，时区偏移规范化，拒绝 year 0000、闰秒 60、hour 24 与越界偏移），与公开 `validate.py`/Python `fromisoformat` 的微秒及年度边界对齐并更细地保留纳秒/任意小数。
- **整批原子语义**：put 必须有 value、通过对应 `Entity/Relation/IdentityBinding/Evidence/Assertion/Resolution/Event/Capability/Coverage` 冻结 schema（含精确 date/date-time 格式）且逻辑键一致；remove 不得携带 value、目标必须存在、reason 限 `retire/retract/evict`；同批 `(collection,key)` 重复拒绝；不同集合同键字节独立。事件新写入要求 `cause=business` ⇒ `arrival=live`、`cause=backfill` ⇒ `arrival=backfill`、其余 cause 不得新建事件；更新既有事件时 arrival 不可变。全部 mutation 在 staging Map 合并后，对完整结果执行冻结 Snapshot schema 与业务闭合校验（引用、证据、断言/Resolution/实体一致性、形式权威、活跃绑定外部身份唯一、containment 无环、精确微秒/纳秒级时间区间/uncertain/startedAt-endedAt 方向与日期边界、事件到达/证据等），全部通过才产生可提交结果。
- **授权与顺序（P02）**：授权先于任何 wire 解析/回执/状态读取；旧 epoch/错流/错协议/错 codec 先于回执判定；已提交精确重试只确认幂等，不重跑新写基线/图校验、不推进 revision、不触发二次通知（store 仅 `applied` 发出既有 `notifyViewChange`）；撤权或旧代际在回执之前拒绝；错误/冲突/重取均不写入。XCON-28（重复/错 base/gap/旧流/原子 apply 或安全 reset）与 XCON-29（撤权/重授权、旧句柄不复活）在合成 fixture 中覆盖。

## 公共入口、DTO 状态与安全 Result

### 公共入口

1. `@worknerve/contracts/delta`（`packages/contracts/src/delta.ts`，Node-only 私有导出）：`encodeLogicalKey`、`logicalKeyOf`、`decodeLogicalKey`、`deltaDigest`、`buildDeltaReceipt`、`decodeDelta`、`decodeAuthorizedSnapshot`、`stageDeltaSnapshot`、`validateSnapshotSemantics`、`decideDeltaSubmission`，以及常量 `DELTA_COLLECTIONS`、`DELTA_PROTOCOL_VERSION`、`DELTA_CODEC`、`DELTA_DIGEST_SCHEME`、`DELTA_RECEIPT_SCHEME` 与类型。Context 与 ViewClient 可共享同一套键、staging、回执/重置判定；当前未把既有 #61/#62/#64 生产视图切到该入口。
2. `createManagedWorkNerveRuntime({ deltaDatabasePath }).delta()`（经 `@worknerve/core/structure` 与 `@worknerve/dsh-plugin/backend` 的既有入口可达；`ManagedRuntimeOptions` 仅新增可选字段，运行时仅在显式提供路径时打开）：返回窄 owner 端口 `initialize`、`reset`、`grant`、`revoke`、`openHandle`、`apply`、`read`；不暴露 SQL 句柄、原始表或数据库驱动。未提供 `deltaDatabasePath` 时既有行为完全不变。
3. 架构输入：`scripts/architecture-inputs.json` 新增 `contracts/./delta` Node 运行时条目，声明 Ajv 及两份公开冻结资产（`schemas/protocol.json` SHA-256 `711dc8…3ea2`、`registry/extension-registry.json` SHA-256 `d29242…5365c`）；`date`/`date-time` 由本入口的精确校验器注册，不再依赖 `ajv-formats` 的宽松正则（已从本入口 runtimeImports 移除，包依赖与 protocol 入口未改）。未改冻结资产、协议、依赖、锁或根配置。

### DTO / 冻结边界状态

- rc.2 `reference/S1-RC02-05/schemas/protocol.json`、`registry/extension-registry.json`、`validate.py`、`exchange.py` 均为只读未改；不新增/修改任何 wire 字段、协议版本或冻结 ABI；现有 `packages/contracts/src/protocol.ts` 与 `decodeCanonicalSnapshot` 未改。
- `DeltaStreamIdentity`、`DeltaReceipt`、`DeltaHandle`、store 返回状态及 SQLite 表是可信内部类型/私有持久结构，不是公开 wire DTO；rc.2 Delta/Snapshot 是唯一网络结构。现有 `view.ts` DTO 未改。
- 解析器为独立严格 JSON 实现：拒绝重复属性（含转义后的重复名）、原始/转义孤立 surrogate、非法 UTF-8、非有限/整数舍入/非安全整数、尾随内容、缺字段与未知字段；**前导 UTF-8 BOM（`EF BB BF`）在 string 与 bytes 两条入口均一致按 `invalid-json` 拒绝，不静默剥离（bytes 解码使用 `ignoreBOM: true` 保留 U+FEFF 交给严格解析器）；字符串值内部的 U+FEFF 仍是合法 Unicode scalar**。Ajv 对冻结 `Delta`、九记录定义与 `Snapshot` 做校验，不做 coercion/removeAdditional；其 `date`/`date-time` format 注册为与 `parseExactInstant`/`isValidProtocolDate` 相同的精确校验器（拒绝 year 0000、闰秒 60、hour 24、非法日历日、越界偏移）。`revision`/`baseRevision` 另做 exact integer + 安全整数检查，接受 7.0 这类精确等值整数 token，拒绝 10.5、9007199254740991.1、1e-400、9007199254740992/3 等。
- 业务语义校验按公开 `validate.py` 的 `validate_snapshot` 规则移植：`validateSnapshotSemantics` 先校验冻结 Snapshot schema（含精确格式，与参考 validator 先 schema 后上下文一致），再做 extension registry 合并检查、实体数据、断言属性路径/值、Resolution 选择/权威/质量、实体-Resolution 一致性、引用闭合、证据、绑定、关系环/类型、事件 legacy/snapshot-diff 及精确时间方向校验。时间比较不再使用 `Date.parse`：`parseExactInstant` 以正则解析 `date`/`date-time`，`validCalendarDate` 校验 year 0001–9999/闰年/月日、时分秒范围，`±HH`/`±HHMM`/`±HH:MM`/`Z`/`z` 偏移归一化为 UTC 秒，任意长度小数秒去尾零后用十进制字符串按位比较（微秒/纳秒及更细反转均拒绝）；`timeValue/timeOrder` 覆盖 `interval`、`uncertain`、实体 `startedAt/endedAt`，`date` 日期亦校验日历与 year≥1。公开冻结 `fixtures/default.json`（403 entities 等）通过新 `decodeAuthorizedSnapshot`，作为有限同口径证据；未做随机差分/fuzz。

### 安全状态 / Result

| 入口 | 状态 |
| --- | --- |
| `decideDeltaSubmission`（纯共享判定） | `unauthorized`；`rejected{reason}`（编码/JSON/schema/记录/key-record 不一致/重复 mutation/缺删除目标/remove reason/event arrival/结果闭合失败等）；`resnapshot{reason}`（`base-mismatch`/`epoch-mismatch`/`stream-mismatch`/`protocol-mismatch`/`codec-mismatch`，含旧编码 key）；`conflict{commit-id-reuse\|receipt-integrity,commitId}`；`replayed{receipt}`；`accepted{receipt,snapshot,delta}`（仅计划，尚未提交） |
| store `apply(handle, wire)` | `applied{receipt,currentRevision,baselineGeneratedAt}`；`replayed{receipt,currentRevision,baselineGeneratedAt}`（不回退）；`conflict`；`resnapshot`；`rejected`；`unauthorized`；`unavailable`（关闭/代际失效） |
| store `read(handle)` | `ok{stream,snapshot,revision,baselineGeneratedAt,receipts}` 或 `unauthorized`/`unavailable`；撤权/旧 handle 不返回旧状态 |
| store `initialize`/`reset` | `ok{revision,baselineGeneratedAt}`；`invalid{reason}`（含 `invalid-snapshot`/`scope-mismatch`/`duplicate-property`/`invalid-number` 等）；`already-initialized`/`epoch-reused`/`unavailable` |
| store `grant`/`revoke`/`openHandle` | `grant → ok{generation}`/`invalid`；`revoke → ok`；`openHandle → ok{handle}`/`unavailable` |

## SQLite 原子持久与句柄代际

- `packages/worknerve/src/infrastructure/delta-store.ts`：窄 owner；`sqlite-foundation.ts` 打开连接并强制检查 `WAL`、`synchronous=FULL`、`foreign_keys=ON`、`busy_timeout=1000`，连接句柄保持私有。表为 STRICT 且 CHECK/UNIQUE：`delta_stream`（单行 `slot=1`，单流槽，存 stream/codec/revision/generated_at/snapshot_json/stream_generation）、`delta_seen_epoch`（全局已用 epoch，防重置复用）、`delta_receipt`（完整流身份 + commitId + digest + base/revision + receipt_json，UNIQUE(stream…epoch,commit_id)）、`delta_grant`（subject/generation/active）、`delta_handle`（handle_id/subject/auth_generation/stream_generation/revoked）。
- 每次写均短 `BEGIN IMMEDIATE`：`apply` 在事务内先验证 handle（存在、未撤销、subject 匹配、grant active 且 generation 匹配、stream_generation 匹配、streamId/accessEpoch 匹配）→ 读取已存 Snapshot 与当前流回执 → 共享 `decideDeltaSubmission`（authorize 首步）→ `accepted` 才 `UPDATE delta_stream ... WHERE stream_generation=? AND revision=?` 并 `INSERT delta_receipt` → `COMMIT`；任何异常/失败 `ROLLBACK`。`replayed` 只读后回滚，无写。
- `reset(stream, snapshotWire)` 要求新 epoch 未被任何历史使用且不同于当前，严格解码并校验完整授权 Snapshot，原子替换流行、`stream_generation+1`、记录 seen epoch、撤销全部旧 handle；旧回执按旧 epoch 保留为历史但当前流/新 handle 永不可见，新 epoch wire 永远在回执查询前通过 epoch 检查被拒（旧 epoch 不复活）。
- `grant(subject)` 递增该主体授权 generation 并撤销旧 handles；`revoke(subject)` 递增 generation、置 active=0、撤销 handles；`openHandle` 仅在有效 grant 与已初始化流上签发持久 handle。撤销后旧 handle 的 read/apply 返回 `unauthorized`；重新 grant 产生新 generation，旧 handle 永久失效；重启后无效 handle/撤销状态保持。
- 真实临时 SQLite 证据：`delta-store` 用 `DatabaseSync` 直接检查原始表、`PRAGMA quick_check=ok`、`PRAGMA foreign_key_check=[]`；关闭 runtime 重开同一库后状态/回执/grant/已撤销 handle 持久；在另一连接上创建 `BEFORE INSERT ON delta_receipt` 的 `RAISE(ABORT)` 触发器，使 `stream` 更新后回执插入失败，`apply` 抛出、整事务回滚（revision/snapshot hash/receipts/handles 前后相同），移除触发器后同一连接可继续成功提交。

## 跨实现键向量、前后集合与回执差分

- 向量资产：[tests/fixtures/delta-vectors.json](tests/fixtures/delta-vectors.json)（纯 JSON，可被其他语言直接读取）。包含 18 个键向量：九集合基本键、分隔符歧义 `["a","b|c","d"]` 与 `["a|b","c"]`、预组合 `é`/分解 `e\u0301`、astral emoji、引号/反斜杠/换行/制表、控制字符、字符串 `"null"`、U+2028、Unicode resolution 四元组。`encodeLogicalKey` 全部逐字节匹配 `expectedKey`；Python 3.10.10 `json.dumps(v['parts'], ensure_ascii=False, separators=(',',':'))` 18/18 与 `expectedKey` 一致（NFC≠NFD）。
- digest 向量：完整 7→10 wire 字面摘要 `sha256:617a1ef9dde54e75e8e50df8503eb3b8fd3b0f1c6ea509e87b1af468021bc6a8`；同语义但缩进/键序不同的 wire 摘要 `sha256:fdbc6ea38bf02baaf168807846f2165997afbec9523bf2209f21618350f00d95`（不同字节不视为同一提交）。测试同时用独立 `node:crypto` 按公式重算一致。
- receipt 向量：`receiptId = dr1:f41a394da0b5fed326363a7877998b4aada81da6f4db87df9f6e9277504faee2`（stream-a/view-requirements-context/lineage-1/ns-a/ws-a/epoch-1/rc.2/c08-json-tuple/v1/commit-7-10/base7/rev10）；测试用独立 `node:crypto` 重算并断言改变 stream/commitId/revision 即改变 receiptId。
- 前后集合差分（7→10 批）：before 键集合 = `{entities:[R-101,R-102], relations:[rel-1], bindings:[b-1], evidence:[ev-1], assertions:[a-1], resolutions:[R-101/title], events:[e-1], capabilities:[requirements.read], coverage:[src-1/requirements]}`；after = `{entities:[R-101,R-103-需求-😀], relations:[rel-2], bindings:[b-2], evidence:[ev-2], assertions:[a-2], resolutions:[R-103-需求-😀/title], events:[e-2], capabilities:[requirements.context.read], coverage:[src-1/requirements-v2]}`；九集合各自同时有增有删，`afterSnapshot()` 为独立字面预期且与 staging 结果 `deepEqual`。
- 回执差分：before receipts `[]`；after 单条上述 receipt 向量（`applied` 后原始 `delta_receipt` 一行，`receipt_json` 与向量深等）；精确重放及后续 commit 后回执数量只按新提交增加，旧回执保持不变；reset 新 epoch 后当前 `read.receipts` 为 `[]`，旧 epoch 行仅留作历史且不可经旧 handle/旧 epoch wire 读取。

## 消费者 / 生产者兼容清单（仓库现状枚举）

| 角色/位置 | 当前表示与流 | 对 #60 的兼容性/处理 | 证据/状态 |
| --- | --- | --- | --- |
| `packages/contracts/src/protocol.ts` `decodeCanonicalSnapshot`、backend `decodeBackendSnapshot` | rc.2 **Snapshot** 结构/原始字符串 revision token 校验（#54） | 保持原样，仅 Snapshot；未改签名/行为；不消费 Delta | foundation `canonical.test.ts` 14 例、integration `canonical-rc02` 均随全量通过 |
| `packages/worknerve/src/domains/context/{graph,continuation,snapshot,index}.ts`（#61/#62/#64） | R-101 合成需求的私有 Context 节点/边/证据、分页 continuation、`ViewSnapshot` 失效/polling 完整快照；无 rc.2 九集合 DTO | 保持 Snapshot/invalidation；不伪装 Delta 消费者；未改行为/断言；未来可复用 `@worknerve/contracts/delta` 的键/staging/决策但本次不接线 | view-snapshot/context-graph/context-page 等原集成断言在 306/306 中通过 |
| `packages/worknerve/src/capabilities/*`、`domains/context/snapshot.ts` | `ViewClient.query/observe`、`ViewSnapshotBasis{query,basis,version,incarnation}`、轮询/失效全量重取 | 未验证 Delta 消费路径维持 Snapshot（#64 约束）；client/browser 不导入 Node Delta 入口 | 架构检查 client bundle 仍 2 source inputs；browser tsc 与 vite build 通过 |
| R-101 M2 `infrastructure/r101-store.ts` `applyDelta`/`delta_state`、`composition.r101().applyDelta` | 私有单链 R-101 `{baseRevision,nextRevision,requirementId,plannedDate,coverage}`，强制 `nextRevision=base+1`，自有 receipt/token | **保留且未改**；与 #60 九集合 rc.2 Delta 不同协议/不同表/不同入口 `runtime.delta()`；不共享 codec/键/回执；不回退 M2 语义 | r101-delta/store/http/end-to-end 等原集成通过；新增 store 不触碰 R-101 表 |
| `reference/S1-RC02-05/exchange.py`、`validate.py`、`sim03/04`、旧 `src/store.mjs` 等历史/参考 | 历史 Store 用嵌套 resolution、裸 id/key、强制 +1、sort_keys 整对象摘要；SIM03/04 仅部分 JSON tuple helper；P2.1 非 rc.2 | 只读参考/oracle 不改不混流；旧编码键在新模块返回 `invalid-key`→`resnapshot{codec-mismatch}`；新校验移植公开 validate.py 业务约束 | 18 键向量 Python 交叉检查通过；冻结 default fixture 通过；无真实历史生产流需迁移（仓库未发现完整九集合 Delta 生产者） |
| 新增 `@worknerve/contracts/delta`（共享实现）+ `runtime.delta()` SQLite 窄 owner | C08 紧凑 tuple / 严格原始字节摘要 / BOM 一致拒绝 / 精确时间边界 / 九集合整批 staging / 授权-回执-基线顺序 / 持久回执与代际 | 本任务交付的公共共享入口与受管持久应用入口；供未来 Context/ViewClient/生产者共用；当前仅合成 fixture 验证 | 新测试 35/35（首版 30 + 复核整改 5）；未接订阅传输/真实宿主 |
| `docs/reports`、`packages/contracts/README.md` | 本报告与入口说明 | 记录兼容边界、残余与复核状态；不含企业数据/凭据 | 本文件 |

## 实际验证命令、环境与结果

环境：Windows `win32 x64`，Node `v26.15.0`，随 Node 的 `node:sqlite` SQLite `3.54.1`，pnpm `12.27.0`（经 `cmd /c pnpm --version`；PowerShell 直接调用 pnpm 包装无输出，故所有操作直接调用 node/本地可执行文件），Python `3.10.10`（仅键向量交叉检查）。所有命令工作目录 `D:\itemPerson\dsh-worknerve`。

| 命令 | 退出码 | 结果（2026-12-15 SGT） |
| --- | --- | --- |
| `cd packages/contracts; node ../../scripts/build.mjs`；`presentation`/`worknerve`/`dsh-plugin` 同 | 0 ×4 | 四个产物（含 `contracts/dist/delta.js`、worknerve/dsh-plugin 重新打包）成功 |
| `node ./node_modules/typescript-native/bin/tsc -p tsconfig.json` | 0 | 根 typecheck 通过 |
| `node ./node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | 0 | browser typecheck 通过 |
| `node node_modules/vite/bin/vite.js build --config tests/harness/browser/vite.config.mts` | 0 | 15 modules；产出 `index.html`、CSS 1.65 kB、JS 222.94 kB，构建成功 |
| `node scripts/check-architecture.mjs` | 0 | Source graph 31 modules/66 edges；contracts/protocol 96 inputs、contracts/delta 91 inputs（移除 ajv-formats 后）、core/structure 122 inputs、dsh-plugin/backend 123 inputs、client 2 inputs 等全部通过 |
| `node --test tests/architecture/*.test.mjs` | 0 | tests 36 / pass 36 / fail 0（含原协议资产、bundle 边界、core export、workflow 等） |
| `node --test tests/integration/delta-codec.test.mjs tests/integration/delta-apply.test.mjs tests/integration/delta-store.test.mjs` | 0 | tests 35 / pass 35 / fail 0（13 codec + 14 apply + 8 store；含 F-01/F-02 正反例与 store 真实 SQLite 零更新回归） |
| `node --test tests/integration/*.test.mjs`（整改源码恢复/重建后复跑） | 0 | tests 306 / pass 306 / fail 0 / skipped 0，duration ≈ 24.2 s（原 271 + 新 35） |
| `node node_modules/vitest/vitest.mjs run tests/foundation` | 0 | 2 files，18 tests passed（含 canonical 14） |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | 0 | tests 8 / pass 8 / fail 0 |
| `node --test scripts/tests/*.test.mjs` | 0 | tests 49 / pass 49 / fail 0 |
| `node tests/harness/main.mjs` | 0 | 输出 `A: R-101 Release preparation · 2026-12-18`、`B: R-102 Intake review · 2026-12-21`，exit 0 |
| 键向量 Python 交叉检查（读 `tests/fixtures/delta-vectors.json` 逐向量 `json.dumps(...,ensure_ascii=False,separators=(',',':'))`） | 0 | vectors 18 mismatches []；`nfc!=nfd True` |

说明：`pnpm` 根脚本未作为最终证据，以上整改后命令均于 2026-12-15 12:05 SGT 之后重新实跑（最终源码恢复/重建后复跑全集成 306/306）；测试文件使用已构建产物（`packages/contracts/dist/delta.js`、`@worknerve/dsh-plugin/backend` → 重建后的 worknerve/dsh-plugin dist），与仓库既有集成测试一致。

## 关键安全断言的变异测试（临时变异、已恢复、恢复后复测）

备份与恢复使用文件哈希核对。

**首版（head 1c73d0e）变异记录**：`delta.ts` 当时 SHA-256 `54A02D72EED9DBB41399585B23D65C0FF3D99DD3A34D06D68D80D8511C5ADEC2`；`delta-store.ts` 未在整改中改动，仍为 `99585C01951B6CACBDD2DF37B9C646AB80A54008A62BF4FA8ACF4EEB63CF39D5`。

| 变异 | 临时改动 | 实际失败（退出码 1） | 恢复 |
| --- | --- | --- | --- |
| M1 授权绕过（共享判定） | `decideDeltaSubmission` 的 `if (!allowed) return unauthorized` 改为短路永不触发 | `delta-apply.test.mjs`：tests 13 / pass 12 / fail 1——`decision checks authorization before decoding, receipts, or base` 失败（实际 `{status:'rejected',reason:'invalid-json'}`，预期 `{status:'unauthorized'}`） | 恢复 `delta.ts`、重建 contracts；哈希匹配；30/30 复测通过 |
| M2 存储授权绕过（handle） | `delta-store.apply` 跳过 `verifyHandle`，仅取当前 stream 行 | `delta-store.test.mjs`：tests 6 / pass 4 / fail 2——撤权/重新 grant 后旧 handle、epoch reset 后旧 handle 两个测试失败 | 恢复 `delta-store.ts`、重建 worknerve/dsh-plugin；哈希匹配；30/30 复测通过 |
| M3 跳过结果语义闭合 | `stageDeltaSnapshot` 的 `validateSnapshotSemantics(next)` 失败分支改为短路 | `delta-apply.test.mjs`：tests 13 / pass 10 / fail 3——单删被引用实体、残留 dangling/半删除、新写悬空拒绝 3 个测试失败 | 恢复 `delta.ts`、重建 contracts；哈希匹配；30/30 复测通过 |

**本次整改（实现提交 e069d60）对 F-01/F-02 新增断言再次做有效变异**：最终 `packages/contracts/src/delta.ts` 原/恢复 SHA-256 `FDE0540C63DAC55D430A03324401E8C1DB29DA18C52CD319CD768F2AE46589D6`；`delta-store.ts` 仍为 `99585C…39D5`。

| 变异 | 临时改动 | 实际失败（退出码 1） | 恢复 |
| --- | --- | --- | --- |
| M4 丢弃小数秒精度（F-01） | `parseExactInstant` 的 `fraction` 强制置空，退化为仅按秒比较 | `node --test delta-codec.test.mjs delta-apply.test.mjs`：tests 27 / pass 25 / fail 2（精确时间校验、staging/decision 亚毫秒回归失败）；重建后 `delta-store.test.mjs --test-name-pattern="sub-millisecond reversals and year-zero times make zero SQLite"`：tests 1 / pass 0 / fail 1（真实 SQLite apply 回归失败） | 恢复 `delta.ts`，哈希 `FDE0540C…89D6` 匹配；重建 contracts/worknerve/dsh-plugin；35/35 复测通过 |
| M5 放行 year 0000（F-01） | `validCalendarDate` 的 `year < 1` 改为 `year < 0` | codec+apply：tests 27 / pass 25 / fail 2（精确时间/年零测试失败）；store 亚毫秒/年零 pattern：tests 1 / pass 0 / fail 1 | 恢复 `delta.ts`，哈希匹配；重建；35/35 复测通过 |
| M6 剥离 BOM bytes（F-02） | `decodeWireText` 移除 `ignoreBOM: true`，退回默认剥离 | `delta-codec.test.mjs`：tests 13 / pass 12 / fail 1（BOM string/bytes 一致性测试失败）；store BOM pattern：tests 1 / pass 0 / fail 1（真实 initialize/reset/apply BOM 回归失败） | 恢复 `delta.ts`，哈希匹配；重建；35/35 复测通过 |

M4–M6 均使用真实测试输出确认失败，证明新增的亚毫秒/年零/BOM 断言对目标缺陷敏感；恢复哈希匹配后新测试 35/35 通过；最终提交源码与恢复哈希一致。

## 独立预期、实现期失败/更正与观察

- 独立预期来源：原 #60 验收原文、P01/P02 与 C08 §4 文本、公开 `validate.py` 业务约束、冻结 schema/registry、`tests/fixtures/delta.mjs`/`delta-vectors.json` 中字面键/快照/摘要/回执；测试先写字面 afterSnapshot 与向量再对照实现。
- 实现期发现并修正的测试/实现问题（均未降低验收）：
  1. 最初在 `protocol.ts` 增加共享校验 helper；架构测试 `bundle check detects a codec that no longer loads the canonical asset` 暴露新 `delta.ts` 对该 helper 的命名导入会在旧测试桩被替换时改变预期错误形态。改为 `contracts/./delta` 自有 Node 运行时策略直接读取两份冻结资产并由自身 Ajv 校验，`protocol.ts` 恢复原样；架构 36/36 通过。
  2. 键向量生成最初 `separator-entity` 仅给 2 个分量不符合 entities 三元组；修正为合法三元组 `["a","b|c","d"]`，并补充断言非规范键（空白/转义非规范）返回 `non-canonical`、历史嵌套 resolution 返回 `wrong-arity`，两者均归入不可混流而 fail closed。
  3. 扩展 registry 常量最初漏掉 `semanticDefinition`；改为直接导入架构准入并钉 SHA-256 的冻结 registry 资产，测试与冻结资产深等。
  4. 测试用例最初把 remove 语义负例经 `decodeDelta` 包装期待进入 stage，实际解码层已更早返回 `invalid-mutation`；按安全分层分别验证解码拒绝与纯 staging 的 `remove-reason`/`missing-remove-target`，未移除任何负例。
  5. **独立复核 F-01/F-02 更正**：首版报告声称按 `validate.py` 覆盖时间方向，但实现使用毫秒精度 `Date.parse` 且 Ajv 接受 year 0000/闰秒等，不能支持该声称；首版 bytes BOM 被 TextDecoder 默认剥离，与 string 路径不一致。本次已按上节替换精确时间实现/格式校验并统一 BOM 拒绝；旧声称已由修复后的实现与回归取代，未降低任何原断言。
  6. 整改实现中直接调用 `validateSnapshotSemantics` 原先只跑上下文规则；现按公开 `validate.py` 先跑冻结 Snapshot schema（含精确格式）再跑上下文规则，使直接调用与 `decodeAuthorizedSnapshot`/staged 结果同一边界。
- 观察：公开冻结 `fixtures/default.json` 403 entities 等通过本实现校验（说明移植规则与公开 fixture 同口径）；未运行完整 Python `jsonschema` 对任意候选的差分，也未做属性模糊测试或未授权/隐藏数据测试（任务范围仅合成公开数据）。

## 未测项 / NOT RUN、残余限制与回退入口

**NOT RUN（未验证，不声称通过）**

- 首轮独立复核已完成（绑定 head `1c73d0e`，结论 NEEDS_REVISION，F-01 Medium/F-02 Low）；**复核后的独立复验尚未执行**；本报告不预签任何 PASS/验收。
- 真实宿主、真实授权/身份/PDP/SQLite 多进程并发/进程崩溃掉电恢复、企业数据/凭据、外网、订阅/推送传输、发布部署、阶段/产品验收均未运行（不在授权范围）。
- Context/ViewClient 生产 Delta 增量消费未接线、未端到端验证；现有路径仍为 Snapshot/invalidation。browser Playwright e2e 未运行（仅 browser tsc 与 vite build 通过）。
- 跨语言完整实现差分、随机/属性 fuzz、性能/大规模压力、并发读者/写者竞争压力、磁盘满/IO 错误/电源故障注入未运行；仅完成独立键向量 Python 交叉、独立 node:crypto 摘要/回执向量、临时 SQLite 触发器事务回滚与重开持久性。
- 真实既有持久流迁移未执行（代码库未发现已投产完整九集合 Delta 流；历史参考只读不混流）。

**剩余限制**

- 单流槽：每个 Delta store 数据库同时只承载一个活动逻辑流/epoch；不支持多流复用或并行流合并。符合“限单流应用”。
- 授权模型是合成受信 owner 的本地 grant/generation+持久 handle 门禁（类似 R-101 合成单写入者），不是完整 Authorization Kernel/真实宿主身份；生产接入须由可信授权端口/内核签发与验证，且不能把 `grant/openHandle` 暴露给不可信调用方。纯 `decideDeltaSubmission` 已接收可信 `authorize` 回调，便于后续替换。
- 精确字节摘要/回执命名（`worknerve.delta.submission/v1`、`worknerve.delta.receipt/v1`）是本实现明确的版本化契约，跨实现必须采用同一公式；未证明外部/历史消费者已采用，也未实现若传输不能保留精确字节时的规范化传输 ADR。
- 严格语义校验覆盖公开 `validate.py` 的 `validate_snapshot` 约束及冻结 extension registry（当前资产仅含 `enterprise.example.sql-review`）；新扩展类型须更新冻结 registry 资产及架构准入。时间格式/比较已按冻结 schema 接受的 ISO/RFC3339 形式实现精确微秒/纳秒/任意小数及 `Z/z`、`±HH`、`±HHMM`、`±HH:MM` 偏移规范化，拒绝 year 0000、闰秒 60、hour 24、非法日历日与越界偏移，并以公开 `validate.py` 的 `datetime.fromisoformat` 语义为对照；未与 Python 3.13 所有非规范 ISO 扩展语法（例如基本/周日期、任意分隔符、时区秒级偏移）做全量差分，仅以合成正反例与公开 default fixture 验证。BOM 已在 string/bytes 一致拒绝并覆盖真实 store；未做随机差分/fuzz。
- SQLite 采用单行完整 Snapshot JSON + 回执表，不是九张规范化记录表/索引；每次 apply 读取并序列化整份快照，大规模性能/并发扩展性未测。数据库文件无加密/压缩；不存储秘密。
- 空 mutations 的 Delta 在 schema 与单调修订规则下可作为新提交推进 revision（不产生业务事件/新 Snapshot 时间）；真实内部隐藏变化推进公开 revision 的模型未在本任务实现或验证，当前只处理公开授权 wire。
- R-101 M2 私有 Delta 与 #60 保持隔离，没有做统一升级/迁移；旧 `exchange.py` 强制 +1/嵌套键语义不被新流接受。
- `stageDeltaSnapshot` 仅为受信 post-decode staging 入口（见 JSDoc/README/本报告），不承担原始 wire 解析/摘要/回执职责；不可将其手写对象入口当作公共 wire 路径；公共 `decodeDelta`/`decodeAuthorizedSnapshot` → `decideDeltaSubmission` → store 路径严格。未验证路径保持 Snapshot。
- 新代码只由公开合成 fixture 验证；未宣称 Delta Ready、未启用任何默认消费路径。

**回退入口**

- 不提供 `deltaDatabasePath` 或继续调用既有 `query/observe/r101()` 即完全维持原 Snapshot/invalidation 与 M2 行为；新路径独立文件/独立表与独立导出，未改冻结资产/协议/旧路由。禁用 `contracts/./delta` 接入即可回到纯 Snapshot；已应用的 SQLite 数据可通过新 epoch 的完整授权 Snapshot reset 重置，或丢弃本次新增独立 Delta 库文件，不影响 R-101/基础表。

## 独立复核与下一步

- 首轮独立复核：绑定首版 head `1c73d0ed2ae4a39ec6f826c8444b66ec2a7e15b2`，结论 **NEEDS_REVISION**，仅 F-01 Medium、F-02 Low；复核报告链接本实施会话未取得，记 **Unknown**（由协调者提供的复核消息与草稿 PR #90 记录）。该轮其余架构/键向量/授权→回执→基线/SQLite 原子回滚/代际/回归通过。
- 本次整改提交：实现/测试/README `e069d60a280398b1f9122225f974b8b82d73280c`；本报告随后提交；草稿 PR #90 同一分支 `codex/m3-c08-delta`，保持 draft、不合流、不 ready、不自签 PASS。
- 复核后的独立复验链接与结论：**待协调者组织未参与实施的新上下文执行（Unknown）**。下一步由协调者安排独立复验/必要的返工；复核前不合并、不 ready、不签发验收。剩余缺口与 NOT RUN 按上节如实移交。
