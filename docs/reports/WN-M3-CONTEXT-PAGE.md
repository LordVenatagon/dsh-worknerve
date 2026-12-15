# WorkNerve #62 · M3 需求列表绑定查询、授权与总预算的可信续页 · 交付与验证报告

## 任务、授权与候选状态

- 任务：`WN-M3-CONTEXT-PAGE` / [#62](https://github.com/LordVenatagon/dsh-worknerve/issues/62)，父目标 [#2 需求工作台](https://github.com/LordVenatagon/dsh-worknerve/issues/2)；已登记 intake：[issue #62 comment 7720742161](https://github.com/LordVenatagon/dsh-worknerve/issues/62#issuecomment-7720742161)。
- 授权：[常设授权 WN-STAGE-CONTINUE-20261215-r1](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7719924098) 已启动 M3，按 GOV-001 §3.1 / DEV-MAIN-1 与 AGENT-ENGINEERING §8.2 连续推进；[M2 #49 阶段验收通过](https://github.com/LordVenatagon/dsh-worknerve/issues/49#issuecomment-7719768586) 为前置基准。
- 执行身份：DSH 工程入口协调者 `lead` 委派的独立实施会话 `context-page-implementer`；attempt `m3-context-page-01`；单一实施写入线；分支 `codex/m3-context-page`；工作区 `D:\itemPerson\dsh-worknerve`。
- 起始基准：`main` = `e3adf1ef3f5c78131f511f0ccba41e87bfb80972`（#61 PR #86 合流后，工作区 clean）；已确认 SGT 2026-12-15 10:08 处于每日 02:00–20:00 执行窗口。
- 候选提交：实现 `3de4f88080b766c43c4350ac8a926ea9aa3286e3`；测试/fixture `95a94918a2468b4111c7b31ba332900a23aaa0fc`；本交付报告位于其后的报告提交。**最终候选 head = 包含本报告的 `codex/m3-context-page` 提交**，精确 SHA 以交付回执与草稿 PR 的 head 为准（未合入 main）。
- 状态：`review-ready`（仅实施方自测与证据交付；**独立复核待新上下文执行，本报告不签发 PASS、M3 阶段验收或产品验收**）。
- 范围：仅为工作台需求列表 `requirements.read` 增加绑定查询、授权与剩余预算的可信续页；复用 #61 的授权/`contextRevision` 与排序入口，不另建授权、订阅或持久 token 系统；仅合成数据；不涉及真实企业/凭据、封存 #10/PR21、协议 rc.2、外部网络、发布/部署、订阅/Delta。

## 原目标与本次交付

原先 `requirements.read` 一次返回当前授权可见的全部需求，没有续页、总预算或跨页失效语义。本次在同一真实 facade（`createBackendRuntime`/`createManagedBackendRuntime` 的 `openView(subject).query(...)`、`connectView(peer).query(...)`，以及受管 `r101View(subject).query(...)`）上为 `requirements.read` 增加**按需启用的有界分页查询**：

- 未携带分页字段的旧请求保持原样：`{status:'ok', requirements, coverage}`、无 `page` 字段、不要求可信 fence/时钟，R-101/#61/旧展示回归不变。
- 携带任意分页字段（`pageSize`、`maxItems`、`filter`、`sort`、`continuation`）时进入新的有界契约：白名单过滤/稳定排序、opaque continuation、固定基线、授权 fence、总预算、TTL 与单令牌幂等/单后继语义。
- 成功页深冻结；旧页可重放但必须重新通过当前权限与基线复核；无法继续时返回 `cursor-invalid` 安全重取，或 `unavailable` 拒绝并失效句柄；畸形/越权请求返回 `invalid-request`。

## 设计对应（DD-04 / J03 / J04 / J05）

| 原文要求 | 本次实现与证据 |
| --- | --- |
| DD04 §2：ApprovedQuery 白名单 selector（过滤、排序、页大小、continuation、预算），非任意 SQL/JSON path；不建第二授权或事实库 | `ViewRequest` 仅接受 `pageSize/maxItems/filter/sort/continuation`；`filter` 仅 `plannedDateFrom/plannedDateTo/titleContains`（公开投影字段），`sort.field` 仅 `id/title/plannedDate`、方向 `asc/desc`；分页请求任何未知键（含 `offset`、`remainingBudget`、`budget`、`afterKey`、`subject`、`scope`、`destination`）一律 `invalid-request`。旧请求携带位置/预算类字段同样 `invalid-request`；旧请求自报 `subject` 仍按历史行为忽略且从不作为授权依据。 |
| DD04 §3、XCON-25：先授权裁剪再过滤/排序/计数；隐藏属性、记录、存在性、数量不得成为 oracle；缺省 keyset/opaque continuation 不暴露私有序列/隐藏计数 | `computeCurrent` 只对 `mayRead(id)===true` 的记录调用 `source.find`，只投影 `id/title/plannedDate`；隐藏/未授权记录不进入过滤、排序、预算、`hasMore`、token 或基线；`findCalls` 永不包含隐藏 ID。`titleContains:'Hidden'`/匹配隐藏记录的过滤返回与不存在相同的 `ok` 空页。响应无总数字段；`remainingBudget` 仅客户端自身预算，`hasMore` 仅表示授权过滤结果中是否还有更多。 |
| DD04 §3、STRUCTURE J03：稳定排序 + canonical tie-breaker；逐页拼接等于同基线授权全量结果 | 排序比较按 UTF-16 code unit 稳定确定；主键方向 `asc/desc`，同值始终以 `id` 升序 tie-break（即使主排序为 `desc`）。默认 `id asc`。fixture 源顺序故意与 id 顺序不同，`plannedDate` 同值跨页、`title desc` 同标题跨页均有对照；移除 tie-break 的变异导致 3 例失败。 |
| DD04 §3、XCON-26：令牌绑定 query fingerprint、scope/purpose/route、版本/语义、授权 fence、固定基线、last sort key、剩余总预算、有效期 | 每个视图句柄独占 token registry；chain 绑定 `{subject, scope, destination, purpose:'requirements.read'}`、归一化查询指纹（含契约版本 `requirements.read/v1`、过滤、排序、`pageSize`、总预算 `maxItems`）、可信授权 revision、基线（授权过滤排序后的完整公开投影行 + `coverage`）、逐令牌 `afterKey:{sortValue,id}` 与剩余预算、`issuedAt/expiresAt`（60,000 ms）。令牌为 `rq1.<randomUUID>` 随机不透明字符串，只在本句柄 registry 中解析，不接受调用方自报位置或预算。 |
| DD04 §3、STRUCTURE J03：每页当前权限重验；可证无关变化可续读；相关改期/插入/删除/排序/成员变化不得静默拼接，需 `cursor-invalid` 安全重取 | 每页/每次重放重新执行当前句柄与授权检查并重新计算授权投影：仅当完整授权过滤排序行与 `coverage` 和基线逐项相等才继续。隐藏记录/隐藏属性/未授权记录变化、已授权但过滤结果不变的可见记录变化、以及 `source.revision()` 变化均允许续读；可见记录改期、插入、删除、排序值变化、移入过滤集、coverage 变化使旧令牌 `cursor-invalid` 并清除该 chain；新查询从当前授权数据安全重取。 |
| DD04 §3、XCON-29：cache/cursor 命中也重验当前许可；撤权后无新交付、旧句柄/旧令牌不复活；重授权需新基线 | 重放命中先重验 revision、此前全部已交付记录许可、重新投影比对基线及最终栅栏，再返回原冻结页。已交付记录撤权/被拒 → 永久失效该 paged 句柄并清空令牌（返回 `unavailable`），重授权后旧句柄/旧令牌仍拒绝，新句柄可读当前授权。未交付可见记录撤权或无关新授权 → 仅旧授权代际令牌失效（`cursor-invalid`）且不影响同句柄已按新代际启动的 chain；句柄可重新开始。 |
| DD04 §3：可信授权 fence、并发撤权与重授权；无可靠 fence 不虚假宣称一致 | 分页契约强制要求 `RequirementAccess.contextRevision(subject, context)` 返回非空字符串或有限数；缺失/undefined/空串/NaN/抛错在读取源之前 `unavailable` fail closed（旧非分页读取保持原行为）。每页在投影前、投影后、最终交付前执行“revision 相等 + 已交付/本页可读”的多次复验栅栏；查询钩子内触发撤权会被丢弃并失效句柄。受管 `r101View` 复用 store 持久 `contextRevision`，注入 ports 时再与外部 revision 组合。 |
| DD04 §3：短读/不长期占用读事务；令牌有效期与有界 token/cache；关闭释放 | 纯内存同步域逻辑无 IO/DB import，不跨页持有读事务或数据库句柄；每页同步读取源并立即完成栅栏与交付。每视图 registry 最多 64 个令牌（FIFO 驱逐，插入后继时保护当前令牌），过期/时钟回退令牌在访问时清除，runtime 关闭或观察到句柄失效时释放。受管 R-101 store 既有短 `BEGIN/COMMIT` 读路径与 schema 未改。 |
| DD04 §3：剩余总预算由受信状态保存，重放/并发不复制预算或后继；预算耗尽明确限制 | 总预算 `maxItems` 在首令牌创建时写入 chain；每个未消费令牌仅能同步提交一次：标记 consumed、缓存同一冻结结果与唯一后继、扣减一次预算；并发/重复 `Promise.all` 全部返回完全相同的页、`remainingBudget` 与同一个后继令牌；旧令牌重放仍只返回原页。客户端修改 `maxItems/pageSize/filter/sort` 均因指纹不匹配 `cursor-invalid`，超上限/畸形 `invalid-request`。预算耗尽且仍有授权结果时返回 `hasMore:true, remainingBudget:0, limitations:['budget-exhausted']` 且不发后继；恰好读完返回 `limitations:[]`。 |
| DD04 §4、XCON-26：分页供工作台列表集成；取消/关闭/peer disconnect 语义保持 | facade 返回稳定公开 DTO，含逐页授权行、限制和 opaque continuation；深冻结防篡改。既有 `ViewSessions` 的排队取消、generation 切换、peer route/scope/destination 校验保持一致；查询钩子内取消不消耗令牌、不扣预算。新句柄/运行时重启可重新开始，旧令牌在新句柄/重启后 `cursor-invalid` 或旧句柄 `unavailable`。 |

## 公共契约、调用入口与状态语义

真实调用入口（未新增网络/宿主协议）：

- `createBackendRuntime(ports).openView(subject).query(request, signal?)`
- `createBackendRuntime(ports).connectView(peer).query(request, signal?)`（`authorizePeer` 绑定 channel/subject/scope/destination，route/scope/destination 变化使旧连接失效）
- `createManagedBackendRuntime({ ports?, r101DatabasePath?, ... }).openView/r101View(...).query(...)`（受管 R-101 view 的分页从 store 持久 revision 取 fence；`openView` 沿用注入 `ports.source`/`ports.access`）
- 受信任 bootstrap 新增可选 `RuntimePorts.clock?: () => number`（默认 `Date.now`，仅用于分页令牌有效期；测试注入确定性时钟）。分页 fence 复用既有 `RequirementAccess.contextRevision(subject, context?)`，不新增权限源。

请求字段（`packages/contracts/src/view.ts` 的 `ViewRequest`，全部可选且仅用于 `requirements.read` 分页请求）：

```text
pageSize?: 1..10 的整数（默认 10）
maxItems?: 1..50 的整数，整条续页链的总交付预算（默认 20；每个令牌/后继不能放大）
filter?: { plannedDateFrom?: 'YYYY-MM-DD', plannedDateTo?: 'YYYY-MM-DD', titleContains?: 1..80 字符 }
          // 日期闭区间；标题为区分大小写的子串匹配；字段均在授权后对公开投影生效
sort?: { field: 'id' | 'title' | 'plannedDate', direction?: 'asc' | 'desc' } // direction 默认 asc；同值 id 升序 tie-break
continuation?: 非空字符串（≤128 字符），只能来自上一页响应；不透明、非 bearer token
```

- 分页请求（上述任一字段已定义）走严格校验：未知字段、`requirementId` 与分页字段同用、越界/非整数/类型错误、隐藏/未白名单过滤或排序字段、非法日期、颠倒区间、`filter`/`sort` 非普通对象、空或超长标题条件、畸形 continuation 均返回 `{status:'invalid-request'}`，不读源、不消耗令牌。
- 非分页旧请求不触发分页逻辑；为防自报位置/预算，携带 `offset/skip/remainingBudget/remaining/budget/afterKey/lastSortKey/sortKey/position/cursor` 的 `requirements.read` 请求返回 `invalid-request`；旧请求中无关的 `subject` 等字段仍按历史忽略（从不作为身份或授权）。
- 等价归一化查询被接受：如原查询显式 `sort.direction:'asc'` 与续页省略 direction、原 `filter:{}` 与省略 filter 归一化相同；归一化不同即指纹不匹配 `cursor-invalid`。

成功结果（`ViewResult` 的 `ok` 分支保留原字段，新增可选 `page`）：

```text
{
  status: 'ok',
  requirements: RequirementView[],          // 深冻结；仅当前授权公开字段 id/title/plannedDate
  coverage: 'complete' | 'unknown',
  page: {                                   // 仅分页请求返回
    hasMore: boolean,                       // 授权过滤结果中是否还有未交付行
    remainingBudget: number,                // maxItems 减去本链累计已交付数
    continuation?: string,                  // 仅 hasMore && remainingBudget > 0 时签发；恰好一个后继
    limitations: [] | ['budget-exhausted']  // hasMore && remainingBudget === 0 时明确预算耗尽
  }
}
```

错误/拒绝语义：

| status | 语义 |
| --- | --- |
| `unavailable` | 句柄/generation 非活动、peer 当前绑定失效、分页所需可信 revision 缺失/非法或运行中消失、可信时钟缺失/非法、已交付范围撤权导致句柄永久失效、源不可用、最终栅栏失败。不交付任何页数据；`cursor-invalid` 与 `invalid-request` 不泄漏内部原因细节。 |
| `cursor-invalid` | 未知/随机/篡改/被篡改参数/已过期/被容量驱逐的令牌；续页请求切换过滤/排序/页大小/预算/默认值等指纹不匹配；授权代际变化（旧代际令牌）；基线相关变化或 coverage 变化；重放时基线已不可保留。客户端应丢弃旧令牌并以新查询安全重取。 |
| `invalid-request` | 分页/旧请求字段形状或白名单违规，或把分页/续页字段用于 `requirements.context.read`（目的隔离，令牌永不被其他用途解释）。 |
| `cancelled` | 排队前取消（不读源）、运行中 signal 取消（不提交令牌/预算）；既有语义保持。 |
| `unsupported` | 未知能力（在分页字段校验之前判定，保持旧契约）。 |

## 令牌与基线内部状态（供复核对照）

- 每视图句柄按需创建 `createRequirementPager`；`close()` 与 runtime `onClose` 清空 registry 并设置永久失效标志；观察到 `!generation.active() || !current()` 时关闭 pager。
- `Chain`：`fingerprint`、归一化 `query`、冻结 `binding{subject,scope,destination,purpose}`、`authRevision`、完整授权过滤排序后的冻结 `rows`、`coverage`、`deliveredCount`。基线不是原始源版本或摘要近似：每页重新计算完整公开投影并逐字段比较，避免哈希碰撞或把隐藏变化纳入；`source.revision()` 仅作为 fixture 可观测来源版本，可自由推进而不强制失效。
- `TokenEntry`：`token`、`chain`、`afterKey`（上一页最后行的 `{sortValue,id}`，keyset 定位下一行，不使用 OFFSET）、`remainingBudget`、`issuedAt`、`expiresAt`、`consumed`、冻结 `outcome.result`。
- 首令牌无 `afterKey`；后继令牌在每页提交时最多生成一个。已消费令牌重放返回同一冻结结果对象；未消费令牌被并发重放时同步单次提交，只有第一个执行扣预算并登记唯一后继，其余读同一 `outcome`。
- 每令牌 TTL 自签发时刻 60,000 ms；后继令牌从继发时刻重新计 60 s（链总页数仍受 `maxItems` 与每页至少 1 项限制）；令牌重放仍受原令牌到期时刻约束。可信时钟返回非有限值/抛错时清除令牌并 `unavailable`；时钟回退（`now < issuedAt`）视为无效令牌。
- 容量 64 令牌/视图句柄 FIFO 驱逐最老令牌（后继插入时保护当前令牌不被自己驱逐）；被驱逐令牌 `cursor-invalid`。registry 内存与授权匹配行数成正比，不存隐藏或未授权记录；句柄关闭/运行时关闭释放。
- 失效范围：已交付记录不可读、粗粒度已交付需求被拒、栅栏失败或 revision 非法 → 整个 paged 句柄永久 fenced（清空令牌，之后该句柄任何分页请求 `unavailable`，需新句柄）。revision 变化但已交付仍可读 → 仅清除旧授权代际 chain（`invalidateStale`），保留已按当前代际建立的 chain，旧令牌 `cursor-invalid`；句柄未被毒化。基线变化 → 仅清除该 chain，`cursor-invalid`。

## 实际 facade 轨迹（合成输入，可复跑）

以下为对构建产物实际执行得到的真实公开 facade 输出摘要（令牌截短显示；完整随机令牌由 `crypto.randomUUID()` 生成）：

- 多页 + 总预算耗尽（A，`pageSize:3,maxItems:8`，默认 `id asc`）：第 1 页 `[R-201,R-202,R-203]` `remainingBudget:5,hasMore:true`；第 2 页 `[R-204,R-205,R-206]` `remainingBudget:2,hasMore:true`；第 3 页 `[R-207,R-208]` `remainingBudget:0,hasMore:true,limitations:["budget-exhausted"]`，无 continuation。拼接 `[R-201…R-208]` 等于同一基线授权过滤排序结果的前 8 项，没有隐藏数量/总计泄漏。
- 稳定排序跨页同值（B，`plannedDate asc,pageSize:3,maxItems:50`）：页序列 `[R-204(12-15),R-211(12-15),R-202(12-16)]` → `[R-206(12-16),R-208(12-17),R-214(12-17)]` → `[R-201(12-18),R-203(12-18),R-209(12-18)]` → `[R-207(12-19),R-212(12-19),R-205(12-20)]` → `[R-210(12-20),R-213(12-21)]`；12-17 同值两行 `R-208,R-214` 在源顺序中为反向，仍按 id 升序输出；12-18 三个同值跨页边界稳定衔接。
- 并发重放不复制预算（C，`pageSize:2,maxItems:5`）：首令牌 t1 得 `[R-201,R-202] remainingBudget:3`；对 t1 并发 4 次重放全部为 `[R-203,R-204]`、`remainingBudget:1`、同一条后继令牌 t2（`sameSuccessor:true`）；对 t2 并发 3 次重放全部为 `[R-205]`、`remainingBudget:0`、`hasMore:true`、`limitations:["budget-exhausted"]`，无 continuation；用 t2 请求 `maxItems:50` 得 `{status:"cursor-invalid"}`；累计交付唯一项恰 5 个、等于总预算。
- 隐藏/无关变化允许续读（D，`filter.titleContains:'review'`）：第 1 页 `[R-203,R-206] remainingBudget:48`；随后仅改隐藏记录 `R-101`、不影响过滤结果的已授权记录 `R-201`（改为不含 `review` 的标题仍不匹配）、以及 `R-209` 的非投影字段，`source.revision` 推进到 4；旧令牌继续得页 2 `[R-209,R-212] remainingBudget:46,hasMore:false`，投影不变、无隐藏泄漏。
- 相关改期失效并安全重取（E）：`R-210.plannedDate` 由 12-20 改为 12-25，旧续页返回 `{status:"cursor-invalid"}`；同一句柄新查询无 continuation 得第 1 页 `[R-201,R-202,R-203] remainingBudget:47,hasMore:true`，按新基线重新开始。
- 撤权/重授不复活旧令牌（F）：交付第 1 页后 `revoke('A','R-202')`（已交付行），旧续页 `unavailable`；重新 `grant('A','R-202')` 后旧句柄/旧令牌仍 `unavailable`；旧令牌拿到新句柄为 `cursor-invalid`；新句柄分页首面 `[R-201,R-202,R-203] remainingBudget:47,hasMore:true`。另验：仅撤权未交付行时旧令牌 `cursor-invalid` 但同句柄可重新查询；在过滤基线不变但新授权 `R-301` 推进 revision 时旧令牌仍 `cursor-invalid`。
- 无可信 fence / 非法时钟（G）：访问策略无 `contextRevision` 时分页返回 `{status:"unavailable"}`，`listCalls:0,findCalls:0`（未读源）；旧 `requirements.read` 仍 `ok` 返回 14 行且无 `page`；`clock:()=>NaN` 时分页同样 `unavailable`。
- 过期与重放（H，注入时钟起点 `now=1,000,000`）：签发后立即续页 `ok` 得 `[R-204,R-205,R-206]`；`now=1,060,000` 时旧令牌 `{status:"cursor-invalid"}`；到期前 1 ms 重放仍返回原冻结页，后继令牌按各自签发时刻计 TTL。

## 公开合成 fixture 与回归

- `tests/fixtures/requirements-page.mjs`：A 授权 14 条 `R-201..R-214`（源顺序故意乱序，包含 `plannedDate`/`title` 同值与排序键反向组）；B 授权 `R-202,R-204,R-301`；未授权/隐藏记录 `R-101,R-102,R-103` 及对 A 隐藏的 `R-301` 带更早日期/`Hidden`/`restricted` 属性、隐藏 `internalNote`/`rank`；可注入源 revision、任意记录改期/增删、隐藏属性变化、grant/revoke、coverage 变化、可选可信时钟与 peer 上下文绑定。所有预期页/排序数组在测试中独立书写，不读取实现输出生成。
- `tests/integration/context-page.test.mjs`：27 个集成用例，覆盖旧 `requirements.read`/目标读取/unsupported 兼容、默认与五种白名单排序（含跨页同值 tie-break）、过滤/空集/隐藏过滤、隐藏与非投影变化续读、过滤外可见变化续读、相关改期/插入/删除/排序移动/移入过滤/coverage 失效重取、请求切换与 40+ 畸形/越权字段、主体/句柄/peer route/scope/destination/purpose 绑定、已交付撤权+重授、恒定 revision 下资源复验、未交付撤权非毒化、无关授权代际失效但保留当前代际 chain、过滤基线不变但 revision 变化仍失效、重放缓存当前许可与基线复核、首面/续页查询钩子内撤权最终栅栏、无可信 fence/中途消失 fail closed 且不读源、时钟过期/非法时钟、并发重放唯一预算/后继、预算耗尽/恰好读完、64 令牌容量驱逐、runtime 关闭重启/排队取消/钩子内取消、受管 R-101 legacy 与分页/store 撤权及注入 ports fence。

## 实际验证命令与结果

环境：Windows 11 专业版 10.0.26300 / AMD64；Node `v26.15.0`；本机 `pnpm --version` shim 输出为空（exit 0），因此使用等价直接入口，锁定 pnpm 流程由 PR CI 复核。候选提交 `3de4f88` + `95a9491` 之上实跑（报告提交仅改文档）：

| 命令 | 结果 |
| --- | --- |
| `node node_modules/typescript-native/bin/tsc -p tsconfig.json` | PASS，exit 0 |
| `node node_modules/typescript-native/bin/tsc -p tests/harness/browser/tsconfig.json` | PASS，exit 0 |
| `node node_modules/nx/dist/bin/nx.js run-many -t build --exclude dsh-worknerve --skip-nx-cache` | PASS，exit 0，4 项目（contracts/presentation/core/dsh-plugin） |
| `node --test tests/integration/context-page.test.mjs` | PASS，27/27，exit 0 |
| `node --test tests/integration/*.test.mjs` | PASS，137/137，exit 0（原 110 例全部保持 + 新 27 例；含 #61 context-graph 27 例、view、R-101 全链） |
| `node scripts/check-architecture.mjs` | PASS，exit 0；Source graph 27 modules / 54 edges；契约/展示/core/后端/客户端 bundle 边界通过 |
| `node --test tests/architecture/*.test.mjs` | PASS，36/36，exit 0 |
| `node_modules/.bin/vitest.cmd run tests/foundation` | PASS，2 文件 / 18 例，exit 0 |
| `node --test verification/handover/*.test.mjs verification/handover/design-audit.mjs` | PASS，8/8，exit 0（M1 历史 handover 状态未变） |
| `node --test scripts/tests/*.test.mjs` | PASS，49/49，exit 0 |
| `node tests/harness/main.mjs` | PASS，exit 0；`A: R-101 Release preparation · 2026-12-18`，`B: R-102 Intake review · 2026-12-21` |
| `git diff --check` | PASS，exit 0 |

## 变异敏感性（最终候选实跑，源码/构建均已恢复）

每项变异临时修改 `packages/worknerve/src/domains/context/continuation.ts`，经 Nx 重建后仅运行 `node --test tests/integration/context-page.test.mjs`，随后在 `finally` 恢复原文件并重建；最终恢复后新测试 27/27 PASS、Nx build exit 0。未提交任何变异实现。

| 变异 | 结果 |
| --- | --- |
| M1 跳过 `computeCurrent` 授权裁剪（隐藏记录进入投影/过滤/预算） | FAIL：exit 1，pass 4 / fail 23 |
| M2 忽略基线变化检查（旧令牌跨相关变化继续） | FAIL：exit 1，pass 25 / fail 2 |
| M3 忽略 continuation 授权代际检查 | FAIL：exit 1，pass 26 / fail 1 |
| M4 跳过已交付资源当前许可复验（`readable` 恒真） | FAIL：exit 1，pass 24 / fail 3 |
| M5 已消费令牌跳过最终 fence/基线重验直接返回缓存页 | FAIL：exit 1，pass 24 / fail 3 |
| M6 已消费令牌按未消费分支重算（重放分叉/新后继/重复预算） | FAIL：exit 1，pass 24 / fail 3 |
| M7 移除 canonical id tie-break（同值不再按 id 升序） | FAIL：exit 1，pass 24 / fail 3 |
| M8 忽略查询指纹比较（允许换过滤/排序/页大小/预算） | FAIL：exit 1，pass 25 / fail 2 |
| M9 取消 64 令牌容量上限（registry 不驱逐） | FAIL：exit 1，pass 26 / fail 1 |
| M10 忽略令牌过期检查与过期清理 | FAIL：exit 1，pass 26 / fail 1 |
| M11 缺失/非法可信授权 revision 被当作有效 0 | FAIL：exit 1，pass 25 / fail 2 |
| M12 跳过最终交付栅栏（`fenceDelivery` 直接通过） | FAIL：exit 1，pass 26 / fail 1 |

## 残余限制、未测项与回退

- **合成切片与信任前提**：仅在公开合成源/受管 R-101 合成单需求 store 上验证；未接真实企业平台、真实身份/授权存储、真实宿主或外部网络。真实接入前须独立核验 `contextRevision` 是否在每次相关权限变化时单调/线性地变化；若策略提供恒定或欺骗性的 revision 且恰在访问钩子内并发改变许可，同步纯域栅栏不承诺任意恶意策略的原子性（已用恒定 revision 反例验证已交付资源复验仍能捕获撤权；缺失/非法 fence 与运行中消失 fail closed）。本报告不把合成证据扩展为真实安全验收。
- **时钟与 TTL**：生产默认 `Date.now()` 为受信进程时钟；测试注入 `RuntimePorts.clock` 确定性推进。每令牌 TTL 60 s，后继重新计时，链寿命受 `maxItems`（≤50）与每页最小 1 项限制；未提供跨进程/跨重启 token 恢复（重启即安全重取）。时钟被外部篡改/大幅回拨的前向/后向风险按上述回退/失效规则保守处理，未做真实时间漂移测试。
- **资源与配额边界**：每视图句柄令牌 registry 容量 64 有界，基线只保存授权过滤结果行，内存与授权匹配行数成正比（非按字节上限）；新查询可建立新 chain 并获得新的 `maxItems` 预算，未实现跨查询/跨句柄/按主体全局限流配额（不新建授权或订阅系统）；令牌容量/内存未做大列表性能/吞吐/长时压力测试。不长期占用 SQLite 读事务；受管 R-101 store 读路径保持原短事务。
- **旧契约兼容**：非分页 `requirements.read` 未改变返回形状、顺序与无 fence 可用性；R-101 专用 `r101View/r101Source/r101Perception`、`#61` 上下文图查询与缓存/失效行为不变；旧请求中无关字段（如 `subject`）仍被忽略而非拒绝，这是既有测试约束下的兼容选择；分页请求严格拒绝一切非白名单字段。`requirements.context.read` 拒绝分页/续页字段（`invalid-request`），令牌永不被其他用途解释。
- **工作台 UI 集成**：本次交付契约、真实 facade、公开 fixture 与轨迹供工作台列表集成；未在 Atlas/真实 UI 中新增分页列表交互，未运行 Playwright 浏览器验收。`tests/harness/browser/app.tsx` 仅补充两个新错误状态的诊断显示文案以通过浏览器类型检查；`tests/harness/main.mjs` 保持旧展示回归。
- **Not Run**：真实 DSH 宿主探针（`tests/host/*`）、浏览器 Playwright 实跑、真实企业/凭据、网络外发、发布/部署、订阅/Delta、真实多进程/跨节点并发、大列表性能压测、PR CI（待推送后由 CI 跑 pnpm 流程）、独立复核与 M3 阶段/产品验收（独立上下文待执行）。本候选不宣称上述任何项通过。
- **范围自律**：未改设计/规范原文、CI/工作流、根配置、锁文件、冻结资产、协议 rc.2、生产持久 schema 或 #61 代码语义；无新增依赖；未自行合流、标 ready 或签署验收。
- **回退**：回退本分支全部提交即恢复旧 `requirements.read` 与 #61/R-101 行为；契约新增均为可选字段/可辨识状态，continuation.ts、fixture、测试与报告均为加法；无持久化迁移或外部状态需清理。未部署任何制品。
- **下一步**：推送草稿 PR（`Refs #62`），由协调者组织未参与实施的新上下文独立复核（建议重点：真实 paged 调用与 DTO、隐藏/无关/相关变化反例、并发重放预算与单后继、撤权/重授/代际/容量/过期/栅栏、旧契约与 #61 回归、变异敏感性复核）；独立复核前不宣告 PASS/验收。
