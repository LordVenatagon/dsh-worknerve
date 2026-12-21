# WorkNerve — 共享内核详细设计（DD-01–03）

[统一软件设计 / J06](README.md#j06) · [项目导航](../../README.md) · [完整讨论与原始图表](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/KERNELS.md)

**现行阅读版 · 2026-12-10。** [J06 §5](README.md#j06) 的 F1–F5 已整体批准；下文原审计日期、Proposed/候选标题及图源保留以兼容原引用和追溯。它们不再表示 F1–F5 待批准，也不将原明确待实证、待详细设计或未来范围升格为已实现/已授权。具体决策边界与退出以 [J06](README.md#j06) 为准。

 本卷负责 Data/Transaction、Authorization 和 Reactive 的详细设计，使用 J03 共享行为和 C08 原权威。Data 管事实、身份、证据、关系与正式 occurrence；Transaction 是同一可信提交机制，Authorization 管当前许可、fence 与 guard，Reactive 管持久变化和重算义务。各 owner 的业务状态不会因共库而转移。SQLite/node:sqlite 已确定方向；具体 DDL、codec、WAL、交付线性化和部署须经 DP/H。DD01 §6 是 §1–5 的细化；DD02/03 的审计细化与 J03 已纳入 F1/F2 正式基线，具体实现及 DP/H 保留。

**直接阅读路径：** DD01 数据 §14（字段/键/表/关系/提交/生命周期/DP）；DD02 授权 §15（证明/Scope/投影/撤权/交付）；DD03 响应式 §16（依赖/基准/队列/到期/恢复）。

**状态规则：** 本卷是相应详细设计唯一正文；现行已确认约束、审阅候选与待实证能力须区分。原领域权威、J06 的批准状态及 FR/P2/EP 优先。文档重整不构成 Theory Complete、Task Ready 或工程授权；原讨论中的基准、评审过程及历史替代方案以固定版本追溯。
<a name="dd-01"></a>

## 14. DD-01 数据内核与持久化详细设计（Phase II 审计方向已确认，2026-12-09；未达 Theory Complete）

**现行约束（审阅基线，审计收敛方向已确认；联合退出 Open）。** Data/Transaction 维护可信事实、稳定身份、关系、证据与正式 occurrence；薄事务协调不成为另一事实库。以 SEM-002/003/005、C05/C08、PER-003/005、CTX-04、T05、ED06/07、FR/P2/EP 与 [唯一 rc.2 Schema](../../../reference/S1-RC02-05/schemas/protocol.json) 为权威。现有私有 schema 不修改 EntityRef/SourceRef/Relation/Evidence/Assertion/Resolution/Event/FactQuality/Snapshot/Delta 的公共语义。§6 为 DK-A01–06/DK-B01–07 对 §1–5 的细化，有差异优先按已确认方向与 J03；SQLite/node:sqlite 目标已确认，独立可信业务进程优先验证，具体 DDL、codec、拓扑和迁移仍依 DP/H。当前 Connected Perception；系统知识/任务/执行不提前建表。DD01–04 之前的工作基线审阅不等于最终冻结或完整 T-DoD；任务及授权以实际 Issue/J06 为准。

[原审议过程及基准](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/KERNELS.md#14-dd-01-数据内核与持久化详细设计phase-ii-审计方向已确认2026-12-09未达-theory-complete)。

### 1. 数据库选择与部署

首选 SQLite（本地嵌入、关系事务、索引与有界关系查询），PostgreSQL 为实际多客户端共享数据服务/写并发需求出现后的候选，PGlite 为本地 PG 备选，DuckDB 后续只读分析，图/向量库仅在有实证查询需求时作可重建的授权派生索引。不能以多系统关系多就引入多套写权威。PGlite 官方 [about](https://pglite.dev/docs/about)、[getting started](https://pglite.dev/docs/) 表明 WASM PG 可 npm 分发与本地持久化但单连接，尚未检验该工作负载的 fsync/恢复/资源；[DuckDB concurrency](https://duckdb.org/docs/stable/connect/concurrency.html) 偏分析、不同写入并发模型；[PG isolation](https://www.postgresql.org/docs/18/transaction-iso.html) 与 [RLS](https://www.postgresql.org/docs/18/ddl-rowsecurity.html) 是未来服务端候选，RLS 不是 WorkNerve scope/fence 的替代。§6 源码证据复用。

驱动按 §12 最新用户确认采用 node:sqlite（[Node SQLite API](https://nodejs.org/api/sqlite.html)，现有 ADR0001 已有 Windows 合成切片实证），仅重大工程证据触发复审的备选 better-sqlite3（[source/README](https://github.com/WiseLibs/better-sqlite3)，[release notes](https://github.com/WiseLibs/better-sqlite3/releases)，发布版本的预编译分发实际闭包须核实）；不按 npm 包版本推断内含 SQLite 版本。真实 DSH/Node 可用性、SQLite 修复版本、取消/故障、离线依赖闭包均为准入条件。SQLite [WAL](https://www.sqlite.org/wal.html) 公告 WAL-reset corruption 修复 3.51.3 及后续（也有指定回补分支）；运行时核实 SELECT sqlite_version() 及适用修复/维护版本，不能以旧测试代替安全验证。无实际合规驱动则阻断选型，不能下载未审二进制、用户端编译或绕过内网。现有 ADR0001 仍适用其切片，不为理论改现有代码。

建议 WorkNerve 自有 DB 文件，单个受信 runtime 所有者维护全部必须原子提交的表族，不放入 DSH 会话库、不将数据库开放给 Adapter/Agent/UI。单 writer admission，默认选择一个连接由可信所有者管理；短读事务可按真实负载增加 read-only connections，但同主机、受保护路径、WAL checkpoint/长读预算及版本修复验证必需。同步 SQL 若占用 DSH 事件循环超出 P2/宿主交互预算，应将**事务协调与当前 fence 所有者一同**移至专用 trusted worker/进程，不能只拆 DB writer 然后以异步 RPC 猜测撤权顺序。Effect 内存队列不持有事实权威。当前不以 DB 文件建立每源独立库（跨域原子组不能拆），默认本地安全环境一库；多企业产品后置、安全分区仍强制。凭据秘密独立由 Broker 管理，SQLite 默认明文，不等同加密；DB/WAL/SHM/备份/日志都受企业允许的 OS ACL/目录、磁盘保护及保留规则保护，若企业要求加密且无法证明，则不得持久化该数据。禁止把 WAL 数据库放共享网络路径；备份采用一致快照/官方 backup 机制，不只复制活跃 .db；恢复后重新验证身份、权限和 guard，不回滚授权。

SQLite 初始候选配置：foreign_keys=ON（每连接核实）；journal_mode=WAL（真实文件系统验证）；synchronous=FULL（持久回执优先，[PRAGMA](https://www.sqlite.org/pragma.html)）；busy_timeout/队列预算有限且不阻塞宿主长时间；禁加载扩展、参数化预编译 SQL、受信静态 migration。STRICT/CHECK/复合 FK 在目标版本验证后使用。索引基于真实查询，避免把每个 JSON 字段索引化。数据库物理 formatVersion、语义/规则版本、rc.2 protocolVersion、view revision 独立。采用显式 SQL migration + 小型 typed repository（先不引入重 ORM，也不造通用数据库框架）；可逆查询构建器及驱动包装按实际实现证据选。SQLite→PG 不是仅换连接串，需 schema、隔离/锁、索引、迁移/回归；保留业务端口而非承诺 SQL 方言透明。

### 2. 数据结构及所有权（私有 schema 候选）

关键原则：来源事实分区与消费视图作用域不同。Source partition 由可信 C08 生成，包含 workspace/principal/sourceInstance/授权范围安全域；一名获准用户可有多个来源分区。跨源身份对齐、Resolution 及关系只在可证授权的消费上下文中建立，不默认把不同 principal 的数据合并。统一 EntityRef 不等于统一授权。私有键 `p` = authorizationPartition；`v` = 可信视图 scope key（principal/workspace/allowed partitions/operation scope + policy 等必要约束；实际版本/fence 独立）；`ek` = canonical EntityRef 的稳定无歧义 codec，或者等价复合键。每个跨记录引用含所属分区/视图和本地逻辑键，禁止仅凭 id join；对外仍用现行 rc.2 ID。源身份不含 revision、credentials 或 generation；logical collection key 遵 C08。内部整数 revision 用安全编码/BigInt 严格检查，不静默截断到 JS 安全整数之外；外部沿原 schema 允许的 revision 表达。

| 表族（示意名） | 逻辑主键 / 关键字段 | 所有权 |
| --- | --- | --- |
| source_identity | (p, source logical key); sourceInstanceId/resourceType/resourceScope/externalId/incarnation, entity ref, approved identity lineage | Data / identity |
| entity_material | (p,ek); type, validated material, source and revision, evidence references | Data / source material |
| assertion | (p,assertionId); ek, property, typed value, formation, authority classification, observed/valid time, rule version, evidence | Data / assertion |
| evidence | (p,evidenceId); SourceRef, observedAt, minimal approved locator/digest, ruleRef | Data / provenance |
| resolution / entity_view | (v,ek,property)/(v,ek); state, selected assertions qualified refs, quality, policy version, canonical payload; exact basis | Data / trusted resolution, view implementation; not two authorities |
| relation_material / identity_binding | (p,id); typed endpoints, context/validity, evidence/source refs | Data / relations; cross-source derived relation requires explicit verified authority and v scope |
| authorized_relation_view | (v,id); authorized endpoints and evidence-safe projection, basis | Data/Context authorized projection; rebuildable |
| business_event | (p,id); type, subject, occurredAt (typed TimeFact), observedAt, source/evidence/detection, lineage | Data / durable occurrence |
| read_checkpoint | (p,ReadUnitKey); cursorContractVersion, cursor, checkpointVersion, source read continuity | Adapter domain |
| capability_coverage | (p,instance,stream,capability,scope equivalent keys); source quality and approved coverage | Adapter domain |
| control_fence / knowledge_guard | (p,scope/instance/group); epoch, generation, guardVersion, approved digest and state | Authorization/Integration Control |
| commit_receipt / commit_change | (p or trusted transaction scope,commitId); digest, revision, outcome; durable bounded journal ordered by internal sequence and affected keys | Transaction coordination |
| authorized_view_state / authorized_view_delta | (v,viewRevision); base, current fence/semantic basis, durable projection when continuity can be proved | Context, rebuildable except retained delivery/continuity obligations |
| perception_state / attention_receipt / consumer_progress | (v,observationId or consumerKey); episode/seen/intent/outcome/cursor, nextDueAt, evaluation basis | Perception; durable non-rebuildable read/notification history separated from derived risk |
| agent_binding / integration_asset / instance / feedback_case | scoped stable record ID, domain state, version, evidence/approval refs | CTX/T05/T06 respectively |

Above is a logical storage design, not executable DDL or final key codec. Relations within source use composite FK where structurally appropriate; cross-source references are qualified material references plus trusted identity/closure validation, not a fake single-source FK. Use normalized identity, references, property resolution, event and index columns plus validated canonical/extension payload JSON for variable domain shapes; one write authority. Store/assertion evidence many-to-many link tables where required (no unvalidated JSON refs). Do not manufacture event timestamps; null, unknown, missing, deletion distinct per rc.2. Public canonical entity projection and resolution atomically coherent, or invalidate public basis until correct; not two independently writable truths. Internal derived/rebuildable tables clearly marked; authority data, user seen/receipts and unresolved trusted control must not be casually discarded.

Primary query indices: assertion(p,ek,property), entity_material(p,type,ek), source_identity(p,source logical key), relation_material(p,type,fromKey)/(p,type,toKey), authorized_relation_view(v,type,fromKey)/(v,type,toKey), business_event(p,subjectKey,observedAt,id) (business occurrence sorting respects TimeFact), commit_change(internalSequence,scope), read_checkpoint exact key, perception nextDueAt by scope and due state. More indices by EXPLAIN/actual load; public queries never traverse unauthorized vertices then hide them, use trusted authorized projection first. Cross-source materialization with missing authority cannot elevate fallback source. No FTS/vector in initial design; derived index must obey current authorized graph and current guard.

```mermaid
flowchart TD
 A[Authorized source material / Adapter] --> B[Validated unit]
 B --> T[Transaction owner and fence]
 subgraph DB[One trusted durable DB boundary]
 S[Source identity / entity material]
 E[Assertions / evidence / relation / event]
 R[Trusted resolution and authorized view basis]
 C[Checkpoint / coverage / capability]
 F[Control fence / knowledge guard]
 J[Commit receipt / durable change journal]
 O[Perception seen / intent / receipt / cursor]
 K[Binding / Integration / Feedback records]
 end
 T --> S
 T --> E
 T --> R
 T --> C
 T --> F
 T --> J
 T --> O
 T --> K
 J -.wakeup only.-> V[Authorized Context]
 R --> V
 V --> P[Reactive and Perception]
 P --> T
 V --> U[Capability / UI / Agent delivery guard]
```

### 3. Data Kernel + Transaction 的代码位置和接口

```text
packages/worknerve/src/
  kernels/data/
    domain/          # identity, authority resolution, relation/evidence/event invariants
    application/     # reconcile/materialize/read authorized facts
    ports/           # fact reader, qualified references, owned repository interfaces
  kernels/transaction/
    commit-read-unit.ts
    commit-observation.ts
    receipt.ts
    journal.ts
    ports/           # atomic store / recovery, narrow transaction commands
  kernels/authorization/
    domain/          # policy/decision
    application/     # mint scoped handles, revoke, coordinate fences
    ports/           # current fence and trusted caller
  infrastructure/persistence/
    sqlite/          # connection owner, repositories, prepared SQL
    migrations/      # static, versioned, checksum, verification
  domains/adapter/   # ReadUnitKey / checkpoint and coverage semantics
  domains/context/   # authorized query, projection, subscriptions
  domains/perception/# evaluation, personal state, receipts and due work
```

File names illustrative; `kernels/transaction` is Data Kernel shared commit mechanism, not a second domain authority. Infrastructure implements ports, pure domain does not import DB driver/Effect. Application invokes narrow transactions via Effect runtime bridge; no DB handle exposed. Commands typed in trusted boundary, not public wire schema, no general execute SQL/transaction callback to external modules. Interface shape (reuse exact C08 types; these labels are not new protocol):

```ts
interface CommitPort {
  commit(unit: ValidatedReadUnit): Promise<Result<CommitReceipt>>;
  lookupReceipt(key: TrustedReceiptKey): Promise<Result<ReceiptLookup>>;
}
interface AuthorizedFactReader {
  snapshot(scope: VerifiedReadScope, query: BoundedQuery):
    Promise<Result<AuthorizedSnapshot>>;
  neighborhood(scope: VerifiedReadScope, query: BoundedRelationQuery):
    Promise<Result<AuthorizedNeighborhood>>;
  changes(scope: VerifiedReadScope, base: ViewRevision):
    Promise<Result<VerifiedDeltaBatch | ResnapshotRequired>>;
}
```

VerifiedReadScope, ValidatedReadUnit, TrustedReceiptKey internally minted/nonserializable runtime capabilities or equivalent verified handles; branded TS alone not security. Receipt lookup checks current authority and digest/partition so no hidden outcome disclosure; trusted recovery may inspect private receipt without making it public. All I/O outside write transaction. Large pure reconciliation can be precomputed from a consistent authorized input and committed only if **all** relevant material/policy/fence basis still matches (including empty membership/competing assertion insertions); otherwise bounded re-evaluation. Cross-domain transaction is explicitly defined command with participants owning their writes, not generic repository giving permission to mutate all tables.

### 4. Commit, projection, and fault behavior

```mermaid
sequenceDiagram
 participant A as Adapter application
 participant V as Trusted validation
 participant T as Transaction owner
 participant D as SQLite
 participant C as Authorized Context
 participant P as Perception
 A->>V: Read unit / approved versions / source observations
 V->>V: Normalize, validate, calculate candidate outside write transaction
 V->>T: ValidatedReadUnit / id / digest / expected basis
 T->>D: BEGIN IMMEDIATE, verify current epoch/generation/guard and checkpoint
 T->>D: Check exact receipt and all input versions
 alt same committed id and digest, currently allowed
 D-->>T: Existing receipt, no new write/event
 else valid new unit and current basis
 T->>D: Apply facts/relations/evidence/resolution/events/checkpoint/coverage/journal/receipt atomically
 T->>D: COMMIT
 D-->>T: Durable success
 T-->>C: Wakeup, not authoritative delivery
 C->>D: Consistent authorized basis / journal
 C->>P: Eligible events and affected dependencies
 P->>T: CAS personal state + intent/receipt + cursor
 else stale/conflict/invalid
 T->>D: Rollback, do not advance cursor
 end
 Note over T,D: Uncertain commit outcome: reconcile durable receipt before retry
 Note over C,P: Final fence recheck before delivery, old views invalidated
```

Commit steps: trusted admission→bounded network/map→validation→single owner transaction admission→durable fence, exact receipt identity and digest, checkpoint & version comparisons→reconcile safe qualified records/closed references→write all required authoritative changes & internal journal and receipt→commit→notify outside txn. Duplicate replay of same digest returns authorized prior outcome, not a new event; mismatching digest integrity failure. Reject stale basis/epoch/generation/guard before write, no partial watermarks. No network/model/long worker wait inside transaction. Known revoke closes local admission/delivery immediately; writer and persistent revoke are serialized in one trusted boundary; already-linearized commit may complete privately, cannot be newly served under old permission. Ack revoke only on proven durable update, persistence failure fail closed across restart. Cancel is not rollback evidence; unknown outcome lookup receipt, if no receipt and state recovery proven safe, retry same unit key/digest/current authorization; no blind advance. Source failure doesn't invalidate independent others; no unauthorized replay. Corruption/failing rollback isolate owner, no silent reset of authority; derived index rebuild only from safe input, not clearing seen/receipt.

Internal journal sequence not public revision. Initial authorized baseline + durable delta only if compatible current scope/fence/semantic lineage and continuity verified; rc.2 baseRevision must match, revision monotonic not necessarily +1. Initial implementation may use snapshot invalidation fallback where reliable delta not yet proven, but final PER/CTX requirements and FR not waived. Internal journal wakeups may coalesce; business occurrence/receipt durable. Consumer cursor, due work and attention intent atomically persisted; compaction only after relevant durable obligations and retention policy, gap -> authorized resnapshot/recovery (history only when live continuity unproven). Restore from backup reverify current guard/epoch and cannot resurrect old permissions or claim all missing notifications were sent.

**NextGen 工作区事务。** [存储实现](../../../packages/worknerve/src/infrastructure/nextgen-store.ts)在 `BEGIN IMMEDIATE` 内复核工作区 epoch、当前授权代次及任务组合所依赖的前版。新观察的业务数据、任务读取记录、命令回执和历史快照在同一事务内提交。只有提交成功后才向进程内订阅者发送本次变化。重放命中已有回执时不再发布一次业务变化。调用者还可能在提交后失去读取资格，故不能用调用返回值反推事务结局。见[两种不可用结果的对照](#nextgen-observe)。

### 5. Example and test gates (same C08/PER/FR/P2/EP)

Synthetic REQ-050 deployment: authoritative demand source schedule Dec18→20, test platform says Dec19 without schedule authority. Commit holds separate assertion/evidence and authoritative resolution, event only when comparable business change, checkpoint and receipt same transaction. Agent/UI get allowed view; another user's unseen partition does not affect visible count/path/revision. Later same observation corrected Dec20→21 = knowledge, no business occurrence and no parent cursor advance; quarantine suppresses until verified CAS. DEP-7 failure updates relevant user's view, Perception reevaluation stores own observation/intent/cursor without modifying formal requirement. New system knowledge/task plan may reference this identity but retains separate own state, no invented write scope.

Independent expected tests: (1) inject crash before/after COMMIT/after response lost; exact receipt & fact/checkpoint/event atomic; (2) same digest repeat/no extra event, different digest same key conflict; (3) stale checkpoint/epoch/guard plus revoke race and unknown commit; (4) missing evidence, hidden intermediate edge, hidden authority conflict, different principal / source, no leaked public revisions or counts; (5) graph cycles, empty predicate→new item, bounded query, snapshot/delta base mismatch and journal truncation; (6) full-disk / SQLITE_BUSY / IO error / failed migration / backup recovery, authority fails closed and revocation not restored; (7) baseline P2 500 requirements plus existing §10 synthetic 1k/10k/100k entities at measured relation densities, realistic concurrent DSH generation, measure p50/95/99, RSS, event-loop delay, WAL, transaction hold/queue, index query plan; (8) actual Windows/npm-only approved host, DB file access and credentials isolation, secure backup/retention. No arbitrary timing promise; use existing P2/EP/FR conditions, benchmark before locking runtime placement. Check WAL actual patched engine, driver API, no user compiler, prepared SQL/extension disable; test fixture and independent oracle kept separate. Database schema details next: exact physical fields/codecs/migrations for all current domains after user approves DB direction and core data model; no full executable schema, dependency install, workload benchmark, test or engineering change performed this round. Candidate DB SQLite + node:sqlite primary driver, alternate only based on evidence; no extra release requirements.

### 6. DD-01.2 字段、关系、索引及数据生命周期（2026-12-09 Phase II 收敛设计）

基准 1d2d098817bab28f19b95cd8ee1701ee273048f0，用户继续详细设计，不视为最终批准 SQLite/driver。沿本节 §2–5、SEM-005、C08、PER-005、CTX-04；以下为私有 schema 的工程化字段与命令约束，不增 rc.2 字段。现行 [sim03 adapter](https://github.com/LordVenatagon/dsh-worknerve/blob/e8a00f1a1974cf487de151bd20bf9b2c45d79023/src/sim03/adapter.ts) L71/L96–104、[sim03 runtime](https://github.com/LordVenatagon/dsh-worknerve/blob/e8a00f1a1974cf487de151bd20bf9b2c45d79023/src/sim03/runtime.ts) L53/L87–117/L151–172、[sim04 rules](https://github.com/LordVenatagon/dsh-worknerve/blob/e8a00f1a1974cf487de151bd20bf9b2c45d79023/src/sim04/rules.ts) L128–170 已采用 JSON tuple key、SQLite scoped checkpoint、revision、BEGIN IMMEDIATE；正式 C08 codec 与 scope 仍需完整兼容审计。现有代码不移动。

**六个数据区及唯一所有权**：Canonical（Data，source_identity/entity_material/assertion/evidence/relation/identity_binding/resolution/event）；Control（Authorization/Integration，partition/fence/guard/instance）；Acquisition（Adapter checkpoint/coverage，Transaction receipt/journal）；Projection（Context，authorized_view_state/entity_view/authorized_relation_view/delta）；Perception（personal state/receipt/progress/due）；Domain records（Binding/Integration/Evolution，未来系统知识/计划/执行不提前建表）。同一物理库并非公共可写表。Transaction 仅协调命令、各领域拥有数据语义。Resolution 归 Data 可信权威计算，Context 只投影，不独立重新选权威。

#### 6.1 键、类型与表约束

- `p` 为可信持久来源分区（workspace/principal/sourceInstance/许可范围/安全域的无歧义身份），不包含 epoch 或 generation；scope 变化不默认继承旧分区。 `v` 为稳定可信消费视图身份（principal/workspace/授权范围和操作目的/投影定义），与 view epoch、basis、revision 分离；`o` 为 PER 稳定个人观察域（principal/workspace/必要安全分区），不是 UI 查询/过滤器 v。一个 observation 可投影到多个 v，但 seen/episode 不复制。
- `ek` = C08 tuple [namespaceId,type,id]，`sk` = [sourceInstanceId,resourceType,resourceScope 或明确缺失标记,externalId,incarnation 或明确缺失标记]，不含 revision。区分未提供、空值、字符串 "null"；无隐式 trim/case folding。基于现行 JSON tuple codec 审计后锁定兼容表示，历史迁移显式 ADR，不静默换身份。Private composite keys 包含 p/v/o；跨记录 ref 带 owning scope 和 logical key。允许 SQL TEXT 复合键，非全局裸 id。opaque source cursor/版本字符串不能按数字或字典序跨源比较。
- SQLite private version/sequence 用 INTEGER 有符号 64 位，并在 Node 读写验证 BigInt/安全范围；rc.2 公共 revision 仍按其整数 schema 与 TS 安全整数，逼近上限须显式兼容迁移而非回绕。TimeFact 保留 JSON typed point/interval/uncertain/unknown/calendarRef，不强制 epoch timestamp；observedAt 是已知真实观测 instant，索引使用规范化 UTC instant 或等价排序列，保留必要原证据。JSON TEXT 仅通过受信 serializer/schema 验证、SQL json_valid 作为补充；Assertion.value 可能合法 JSON null，SQL NULL 仅表达字段缺失/不适用，不把 null 当删除。摘要绑定确定的规范字节/codec/version 和命令范围；重试复用同一精确已校验输入，不能任意 JSON.stringify 对象键序假设规范。不可变 Artifact digest 仍 ED04。
- PK/FK 明示复合范围、NOT NULL、STRICT/CHECK、外键按每连接启用；限制跨安全域引用，所有 Evidence/Assertion/Resolution/Relation/Event 引用闭合由受信事务核对。FK 只能验证存在不能验证实际授权；跨来源关系和 resolution 的多来源 qualified ref 不用假单分区 FK，使用明确 link 表及允许集合/权威策略校验。数据行删除默认 RESTRICT/显式回收，不用级联删除造成事件/证据/receipt 遗失。

**DK-A01 私有 codec 与公开 ABI 分离。** 私有 EntityKey 为扁平三元组，ResolutionKey 为扁平四元组，SourceKey 的 resourceScope/incarnation 缺失用私有 JSON null（源 Schema 对外可选非空字符串，缺失应省略）；拒绝不合法 Unicode，UTF-8 紧凑固定顺序，无 trim/case/Unicode 归一化，不把字符串 ID 转数字；QualifiedRef 带所属 p，ReadUnitKey 复用 C08。完整内容 digest 另按版本化精确字节契约，不能用任意对象序列化替代；评估 JCS 不等于采用。

**DP-01 已证静态兼容差异（Design Gap）**：C08 §4 规定 resolution 扁平四元组，relations/bindings/evidence/assertions/events/capabilities 单元素元组，Delta revision 单调不必 +1；[历史 exchange.py](../../../reference/S1-RC02-05/exchange.py) L5–13/L20–35 使用嵌套 resolution 元组、裸 id/key、强制 +1。SIM03 adapter L71–72 与 SIM04 rules L128 仅证明部分 JSON tuple 实现，非完整对外 ABI。禁止同一授权流混用 codec；保留历史参考及 oracle，不改旧测试迁就新实现。先枚举现有 producer/consumer/持久基线，交叉运行各集合 put/remove、Unicode、缺失与字符串 null、重复/乱序/间断 revision；锁定唯一 C08 ABI 或经独立兼容 ADR 选择已有等价表示，需换编码时以新授权 Snapshot 重置旧 Delta 基线，禁止静默换身份/降验收。未通过时仅可用合法 Snapshot 降级，不声称可靠 Delta。

**DP-01 兼容复核（2026-12-10，基准 [556c604](https://github.com/LordVenatagon/dsh-worknerve/tree/556c604d2519635962d2fe9d58697ddd62c5b17c)；静态证据 + 有界编码样例，未关闭 Design Gap）。** rc.2 Snapshot 和 Delta schema 的集合一致为九项；Snapshot 不允许额外属性，Delta mutation.key 为非空字符串而不约束编码，故 Schema 单独通过不能证明 C08 语义。S1/SIM02 的 `exchange.py` 同类历史 Store：entities/coverage 为 tuple，resolutions 为嵌套 tuple，其他 ID/key 裸字符串，revision 强制 +1；P2.1 `src/store.mjs` 为前协议独立 upserts/deletes 候选，不是 rc.2 Delta。已验收 #4/#9 的 SIM03 adapter.ts、runtime.ts 和 SIM04 rules.ts、runtime.ts 实际使用 JSON tuple helper、Snapshot/个人投影、实例能力/覆盖键，未在这些文件发现完整九集合 Delta 生产/消费 ABI；当前 Data package 无实际 codec。不能以 helper 或历史测试成功证明正式 Delta。

收敛路径沿用 [C08 §4](../../adapter/T02-INTEGRATION-CONTRACT.md#4-集合键能力切片和-delta-一致性)：现行唯一逻辑键为 C08 的九集合 tuple；若完整消费者审计无已证明等价在用 ABI，则采用 C08 推荐的紧凑 JSON 字符串元组。候选明确只接受实际字符串组成的合法键，不把缺失/null/数字转成字符串，不进行 Unicode 归一化；字符串 "null" 与 null 不同；collection 独立，键解码后按相应集合字段与值匹配。跨语言规范化、非法 Unicode（含孤立 surrogate）拒绝/兼容行为和摘要规则须在实际 codec 准入中核验，不以宿主默认 JSON 序列化隐含决定公共 ABI。旧 codec 与新 codec 不同流混用；已有旧基线如需迁移，停旧增量、重新验证授权、建立新 accessEpoch/lineage 及完整闭合 Snapshot 后才允许新 Delta。相同 epoch 中 public revision 允许非 +1（如 7→10，base=7），base=6 则拒绝并重新取合法基线；不暴露内部序列。旧 epoch 的在途增量、同 commitId 异 digest、键与记录不一致、半事务引用悬空必须拒绝；重复合法 commit 按 C08 幂等。未证迁移和生产/消费端契约前，继续只允许合法 Snapshot/invalidation，不能称 Delta Ready。

本轮实际在临时环境 Node v22.16.0 / Python 3.13.5 对 14 个独立期望的紧凑 JSON tuple 字符串进行双运行时精确比较：九集合各一项（entities [ns,work.requirement,R-101]；relations/bindings/evidence/assertions/events 分别单 ID；resolutions [ns,work.requirement,R-101,status]；capabilities [cap-1]；coverage [source-1,scope-1]），分隔符歧义两项 [a,b|c] 与 [a|b,c]（竖线在此仅表示字段边界），é/emoji/字符串 null 组合一项、分解 Unicode 一项、引号/反斜杠/换行一项。Python json.dumps(ensure_ascii=False,separators=(',',':')) 与 Node JSON.stringify 得到预期 14/14，且 14 个输出互异。只验证有限编码样例，未执行生产 codec、全图、put/remove、digest、迁移、权限及旧 oracle；未锁 ABI，不新增工程授权，不修改原 Schema 或参考实现。工程准入仍按 DP01 表及 #13 适用回归；#9 已历史验收，不重开，实际任务依赖和授权按 J04/Issues 复核。


**P01 DP-01 最终设计准入（Accepted，2026-12-10；基准 [57ef381](https://github.com/LordVenatagon/dsh-worknerve/tree/57ef381fe31b6ea1acbe37b6f4b86bd42c720abb)）。** 复读唯一 rc.2 Schema、validate.py、C08 §4、DK-A01、J03/XCON28 及原历史 Store 差异。用户于 2026-12-10 明确接受完整 P01 DP01 收敛方案（批准基准 `027c509308912062ded31f2124e95e8c701418c3`）。以下编码/消费、重放、迁移及验收设计作为现行工程准入依据；具体生产 codec、消费者、实际 ABI 与兼容证据仍须工程核验。本决定补充而不替换 C08，不修改 rc.2 Schema 或 #10 冻结域，不宣称生产实现通过。

| 决策面 | 已有权威及已批准准入规则 | 失败出口 |
| --- | --- | --- |
| 九集合键 | C08 逻辑键为唯一所有者；无已证明等价的在用生产 ABI 时采用其推荐紧凑 UTF-8 JSON 字符串元组，字段顺序固定，按合法 Unicode scalar 编码、无归一化、无数字/null coercion；私有 SourceKey 缺失标记规则仍 DK-A01，不与公共 mutation key 混用 | 实际发现不同在用 ABI 或跨语言不等价，L2/L3 复审；不混流 |
| 消费与摘要 | 逻辑流身份由可信 view/lineage、namespace/workspace、accessEpoch、protocolVersion 与 codec 共同限定；同流精确 commitId/digest 重放幂等，异 digest 或重用 ID 冲突；同一已验证 Delta 的冻结 UTF-8 输入字节及明确 codec/version 计算摘要、保留精确重试字节，不依赖任意对象序列化；同语义异字节不擅自视为同一提交；若真实传输无法保留精确字节，再按有证等价规范序列化 ADR | 拒绝不可信/冲突输入；回执不可证时合法 reset，不盲重放 |
| 修订与时间 | baseRevision 必须等于当前，revision 严格增加、允许跳号；公共 revision 在 TS 安全整数范围内，超限显式迁移。rc.2 Delta 无 generatedAt，consumer 保存最近实际 Snapshot.generatedAt 作为基线时间，仅更新九集合和 revision；不伪造新 Snapshot 生成时间、不把本地接收时间当业务发生时间；需要新权威生成时间时重新请求 Snapshot | 旧 epoch、错 base、非法整数、无法证明连续性重取授权基线 |
| 原子语义 | 先校验当前权限与 envelope，再 staging 九集合；put 完整合法记录与键一致，remove 无 value、必须存在目标、reason 遵既有语义；同批重复逻辑键拒绝。一次校验完整结果的 schema、唯一性、引用/来源权威/授权及 event arrival 规则，才原子提交；普通修正/迁移不伪造 business occurrence | 任一失败整批不对外生效，不推进公开 revision，不用中间态补救 |
| 兼容迁移 | 不需要保留未采用的模拟 ABI 作为生产标准。既有在用流的 codec/兼容变化必须先停止旧 Delta，重新核实授权，获取新 epoch/lineage 的闭合 Snapshot 再启动验证通过的 Delta。旧测试按固定版本复现，不改旧 oracle | 无真实兼容、隔离、授权证据时只提供合法 Snapshot/invalidation；禁可靠 Delta 宣称 |

```mermaid
flowchart TD
    S["实际授权 Snapshot：revision 7，generatedAt t0"] --> D["合法 Delta：base 7，revision 10"]
    D --> V["当前消费视图 revision 10；基线时间仍为 t0"]
    V -->|实际新 Snapshot| N["新授权基线及其真实生成时间 t1"]
    D -->|校验失败或不连续| R["拒绝整批；合法 reset / Snapshot"]
    R --> N
```

上图仅区分消费修订、Snapshot 基线及真实生成时间；业务事件发生时间由实际业务证据决定，不取本地接收时间。

有限验收设计沿 DP01、C08、XCON02/06/07/28/29：每集合各一个 put/remove 的独立 fixture；整批删除实体及关联可通过，单删仍被引用实体失败；同批重复键、错键、缺字段、非法 UTF-8/孤立 surrogate、Unicode 正规/分解形、JSON 重复属性、数字 ID、字符串 null 与实际 null、revision 超安全整数均应有正负例；base 7→10 合法、base 6→10 拒绝、旧 epoch 拒绝、同精确提交重试不重复事件、同 ID 改字节拒绝、历史 backfill 不变 live。固定实际 Snapshot.generatedAt=t0，合法 Delta 7→10 后仍记录基线 t0、不生成事件时刻，只有真实新 Snapshot=t1 才更新该时间。校验前后集合、revision、receipt、current authorization 与实际公开输出，失败前后可见状态不变（已撤权须先阻断旧展示）；持久性/并发/真实宿主另走 H/DP。上述为测试设计而非运行结果。

**P02 静态反证补充（2026-12-10，基准 `cbb45da3b86c46ab4ca11336c0bba9278cb14da7`；解释既有 C08 幂等、当前授权及 XCON02/06/28/29，不新增协议决定）。** 已应用的 Delta（例如 base=7/revision=10）在回执响应丢失后精确重试，此时当前 revision=10；若先按新 mutation 校验 base=7 将错误拒绝合法重试。消费端应先校验当前授权、实际 view/lineage、epoch、协议/codec 与可信输入，再查同流已提交 commitId/digest；精确已提交重试不再次 apply、不倒退 revision、不重新触发业务事件/动效，仅在当前许可及输出边界仍通过时确认幂等；同 ID 异 digest 拒绝。只有未提交的新 Delta 才进入当前 baseRevision、revision 及整批 staging/graph 校验；无法证明旧回执或连续性时走授权 Snapshot/reset。撤权或旧流必须在回执判断前拒绝，不能通过旧回执泄露数据或恢复旧视图。最近 Snapshot.generatedAt 只是基线元数据，不把本地增量物化结果冒称源端新生成的 Snapshot。以原 DP01/XCON 用例增加顺序断言：7→10 后精确重试不重复；同 ID 异字节拒绝；新 ID 错 base 拒绝；撤权后精确旧重试拒绝；更新到 12 后重试已知 7→10 不倒退。此处为可执行设计预期，未运行生产实现或新增正式验收门槛。若真实 ABI 与该解释冲突，按 GOV-001 §4.1 局部复审。

**理论退出边界（已确认设计，待 P02）：** P01 的用户确认已完成；P02 独立审查未发现新的重大契约缺口后，TD03/07 可按已确认 Connected Perception 设计及有界验证路径通过；DP01 生产 codec/全消费者/旧 oracle/迁移验收仍 Open，可靠 Delta 和相关 ABI 路径保持 blocked。M0/M1 可在独立授权后按原 J04 建设合成骨架与合法 Snapshot 路径；不提前实现 M2、真实授权或生产 Delta。若独立审查发现本设计改变公共语义或缺失必需行为，按 GOV-001 §4.1、GOV-002 §8.4 仅复审受影响项。无新增协议版本、依赖、任务或实施授权。

以下为当前切片字段草案，括号为 PK、分号后为必要其余字段；具体表名/局部优化可由 Codex 在授权后调整。rc.2 原始 schema 字段与 private lineage 同时保留，不能据此省略现行 required 属性。

| 表 | PK；必要字段及约束 |
| --- | --- |
| authorization_partition | (p); workspace, principal, sourceInstanceId, verifiedScopeRef, securityDomain, state, version；仅可信创建 |
| control_fence | (p,instanceId,scopeKey); accessEpoch, generation, state, version, approvedArtifactRefs；授权和实例代次分离，scope 关系明确 |
| knowledge_guard | (p,instanceId,groupKey); guardVersion, state, approvedTargetDigest, reason/evidence refs, correction receipt；generation 与 guard 绑定检查 |
| entity_material | (p,ek); namespace/type/id, validated source material, sourceRevision, materialVersion, sourceRefs, lineage |
| source_identity | (p,sk,bindingVersion) 或等价历史+head；ek, state, identity policy/version, proof ref；(p,sk) active mapping 唯一（partial unique 或等价约束），retired 历史独立；禁止凭 revision/文本相似生成新身份 |
| evidence | (p,evidenceId); qualified SourceRef, observedAt, approved locator/digest, ruleRef, lineage |
| assertion | (p,assertionId); ek, property, slotKey, valueJson, formation, authority, observedAt, validTimeJson, sourceRevision, ruleRef/version, lineage；不可变陈述版本，非自报 authority 决策 |
| assertion_head | (p,slotKey); assertionId、version；复合 FK (p,slotKey,assertionId) 指向 assertion 对应 UNIQUE；只由可信协调器按可证源顺序推进 |
| assertion_evidence | (p,assertionId,evidenceId); 两侧复合 FK；跨源证据另走 qualified link+授权验证 |
| relation_material | (p,relationId); type, fromKey, toKey, contextRefs, role, semanticKey, validFrom/To, source/evidence links, lineage |
| identity_binding | (p,bindingId); canonicalRef, externalIdentity, active/retired, evidence links；非 AgentBinding；source_identity 的 rc.2 投影或等价物化，不为第二写权威 |
| resolution | (resolutionScope,ek,property); state, optional valueJson, policyRef/version, quality, exact input basis；selected/competing assertion qualified links |
| business_event | (p,eventId); type, subject, related, occurredAtJson, observedAt, detection, label, source/evidence links, arrival/description/severity when present, private correction lineage |
| read_checkpoint | (p,unitKey); instanceId,streamKey,capabilityKey,scopeKey,cursorContractVersion,cursor,checkpointVersion,continuity proof；CAS |
| entity_membership | (p,unitKey,ek); exact supported material/basis version, membership state；FK 到 unit/entity |
| assertion_membership | (p,unitKey,slotKey); exact assertionId, membership state/version；复合 FK 到 unit 和对应 assertion 版本 |
| relation_membership | (p,unitKey,relationId); exact supported relationVersion, state；对应版本证据与端点闭合 |
| capability_coverage | (p,unit/capability scope); declared/approved/available state, coverage, freshness, evidence, basis；按 C08 投影 key |
| commit_receipt | (trustedCommitScope,commitId); commandWindow, digest, kind, internalSeq, outcome, committedAt, receipt formatVersion, relevant partition/lineage；成功写入与事实同事务 |
| command_window | (trustedCommitScope,windowId); owner/recovery incarnation, admission state, monotonic close floor 或等价不可重用标识, outstanding outcome obligations；关闭后不得重执行 |
| commit_change | (internalSeq); trustedCommitScope, commitId, cause, qualified changed keys/old-new membership summary, retained safe lineage；unique receipt link；内部非公开流 |
| authorized_view_state | (v); epoch, revision, basis, compatibility, digest, validity/continuity, last private journal cursor；失效与 revision 独立 |
| entity_view / authorized_relation_view | (v,entityKey or relationId); validated authorized payload, basisRevision, type and safe endpoint indices；可重建 |
| authorized_view_delta | (v,epoch,revision); baseRevision, commitId, cause, validated mutations/digest, basis；仅证明连续时保留 |
| perception_state | (o,observationId); stable event/signal key, episode identity, condition/eligibility/seen dimensions, evaluatedBasis, nextDueAt, version |
| attention_receipt | (o,observationId,intentKey); qualified observation version/evidence, delivery outcome/unknown, seen command ref, actual time；不得因重启或 scope 切换制造新 occurrence |
| consumer_progress / due_work | (o or verified consumerScope,consumerKey)/(o,workKey); last durable cursor, basis, mode / nextDueAt, due reason, version；与观察状态同事务 |
| agent_binding / integration_asset / adapter_instance / feedback_case | scoped domain record id; domain-specific version/state, approved/evidence refs；精确字段在对应领域详细设计，禁止假装本轮已完成这些域 |

ResolutionScope 不是任意客户端 v：由可信权威规则在可比较、被许可的完整候选集合与属性级策略中确定；消费 v 只从该可信结论/合法降级生成授权视图。不得以用户看不到胜出来源为由选择次权威并标正式；无合法证据则 unknown/省略，连竞争来源数量也不可泄露。大规模 resolution/view 更新可在同一写事务标记旧 basis invalid，之后按新 basis CAS 重建；新正式事实和旧视图不能作为同一有效快照交付。隐藏来源变化不应无端推动对外 revision；可证明仍安全相同授权结果时不变，否则保守安全失效且不泄露私有原因。

**DK-A02–06 事实与采集归属**：Entity 身份载体 → 来源材料/证据 → Assertion 版本 → Data 所有的 Resolution → Context 授权投影。SlotKey 由稳定 SourceIdentity、EntityKey、PropertyKey、可证稳定语义区分键组成，不含 runId；旧 Assertion 不参与当前事实竞争，Head 只按可证同源顺序/获准纠偏推进。同版本异内容隔离，不能 LWW；跨源 revision 不可比。证据、陈述、关系版本在合法保留期内可追溯，纠偏不篡改发生历史。没有全量 Event Sourcing、通用时态库或万能 EAV 需求。实体 material 不作为可独立修改的正式属性权威。

ED05 完整权威范围且可证缺失语义才允许负向变更，partial 仅获准独立正向组，不推进父 cursor。A/B 重叠 scope 支持对象但 A 独占日期：退出 A 后对象仍在，日期无支持不能提供；若 B 只支持旧日期 V1 而 A 支持 Head V2，退出 A 不自动提升 V1，只有 SEM-005 明确合法陈旧策略且证据/授权仍成立才降级。跨分区独立验权；membership 不替代授权。证据、关系版本与业务事件的闭合检查、退役/evict/retract/correct/invalidate 分离依原契约。

权威解析：①从可信策略取得预期权威来源（包括未连接/缺失的高权威源）、属性/时间/上下文及一致性组；②读取 Head、精确 membership、覆盖与证据，核对版本/身份/guard/可信解析权限；③最高适用权威可证且同级一致→resolved；同级不同值→conflicting；不可证→仅明确获准降级/合法陈旧，否则有缺失证明→absent、无证明→unknown；④跨属性组验证，不能拼出不存在的业务状态；⑤同一提交写 Resolution 或原子失效，Context 仅投影，不因过滤隐藏来源升权。FactQuality 表达独立时效、可用性、一致性、访问；不新增状态、不泄露隐藏来源数量。策略采用确定性 TS 与可信配置，不预建通用规则引擎。[参考 resolution.py](../../../reference/S1-RC02-05/resolution.py) L4–19 证实属性级来源排序/同级冲突，但只对已有候选排名，缺预期权威、当前授权/覆盖、版本 head 和属性组；不能直接用作正式实现。

```mermaid
flowchart TD
 A[Approved source / scoped read unit] --> B[Stable identity and material]
 B --> C[Evidence and versioned assertions]
 U[Exact unit memberships] --> C
 C --> H[Current verified heads]
 P[Expected authority and group policy] --> R[Trusted resolution]
 H --> R
 R --> V[Authorized projection and closed references]
 V --> X[Context / Atlas / Perception / Agent]
```

#### 6.2 最小关系及索引设计

```mermaid
erDiagram
 AUTHORIZATION_PARTITION ||--o{ ENTITY_MATERIAL : owns
 AUTHORIZATION_PARTITION ||--o{ CONTROL_FENCE : owns
 ENTITY_MATERIAL ||--o{ SOURCE_IDENTITY : identifies
 ENTITY_MATERIAL ||--o{ ASSERTION : subject
 ASSERTION ||--o| ASSERTION_HEAD : current
 READ_CHECKPOINT ||--o{ ENTITY_MEMBERSHIP : owns
 ENTITY_MATERIAL ||--o{ ENTITY_MEMBERSHIP : supports
 READ_CHECKPOINT ||--o{ ASSERTION_MEMBERSHIP : owns
 ASSERTION ||--o{ ASSERTION_MEMBERSHIP : exact_version
 READ_CHECKPOINT ||--o{ RELATION_MEMBERSHIP : owns
 RELATION_MATERIAL ||--o{ RELATION_MEMBERSHIP : exact_version
 ASSERTION ||--o{ ASSERTION_EVIDENCE : links
 EVIDENCE ||--o{ ASSERTION_EVIDENCE : supports
 ENTITY_MATERIAL ||--o{ RELATION_MATERIAL : local_from
 ENTITY_MATERIAL ||--o{ RELATION_MATERIAL : local_to
 ENTITY_MATERIAL ||--o{ BUSINESS_EVENT : local_subject
 RESOLUTION ||--o{ RESOLUTION_ASSERTION : selects_or_competes
 ASSERTION ||--o{ RESOLUTION_ASSERTION : qualified_ref
 COMMIT_RECEIPT ||--|| COMMIT_CHANGE : committed_change
 AUTHORIZED_VIEW_STATE ||--o{ ENTITY_VIEW : projects
 AUTHORIZED_VIEW_STATE ||--o{ AUTHORIZED_RELATION_VIEW : projects
 AUTHORIZED_VIEW_STATE ||--o{ AUTHORIZED_VIEW_DELTA : versions
 PERCEPTION_STATE ||--o{ ATTENTION_RECEIPT : observes
```

ER 图展示主要关系，不将跨源 resolution/edge 误读为物理单分区 FK；COMMIT_CHANGE 对可消费业务提交一条 durable journal 主记录，独立控制/失败诊断不一定产生业务变更。不存在对全部正式事实通用级联删除。索引首选 `entity_material(p,type,ek)`, `assertion(p,ek,property)`, `source_identity(p,sk)`, `relation_material(p,type,fromKey,toKey)` 与反向索引, `business_event(p,subjectKey,observedAt,eventId)`, `authorized_relation_view(v,type,fromKey,toKey)` 与反向索引, `commit_change(internalSeq)` 及经证实需要的分区/序列索引, `due_work(nextDueAt,o,workKey)` 只含活动可调度项。按实际查询计划测定覆盖索引，不重复 PK 索引。授权关系读取只在 v 的安全子图 BFS/有界递归，节点/边/深度/时间预算、环 visited set、稳定排序、明确截断；禁止通过隐藏桥节点抵达可见终点。关系层级与 Atlas UI 展开层级独立。

#### 6.3 提交命令及并发

下列为内部接口示意，使用 C08 已有 Result/Failure，不能通过外部 DTO 自造可信 handle。

```ts
type CommitBasis = {
  partition: VerifiedPartition;
  unitKey: ReadUnitKey;
  accessEpoch: string;
  generation: string;
  guardVersions: readonly GuardBasis[];
  checkpointVersion: string;
  inputBasis: VerifiedInputBasis;
};
interface TrustedTransactionPort {
  commitReadUnit(unit: ValidatedReadUnit): Promise<Result<CommitReceipt>>;
  commitCorrection(plan: VerifiedCorrectionPlan): Promise<Result<CommitReceipt>>;
  commitObservation(plan: VerifiedObservationUpdate): Promise<Result<ObservationReceipt>>;
  lookupReceipt(key: TrustedReceiptKey): Promise<Result<ReceiptLookup>>;
}
```

CommitBasis 含所有相关版本（包括旧/新 membership、空集合谓词和策略）；large evaluation 在事务外完成时 CAS 复查全 basis，不只看被选中 assertion。commitReadUnit 依次 admission→当前授权/guard 与 exact digest→查询 receipt（同 ID+digest 已完成时在当前授权下返回安全旧 receipt，不因原 checkpoint 已推进而误判新写）→新事务才查 expected checkpoint/input basis/approved versions→合法 mutations/引用闭合→分配私有 monotone sequence，写事实/证据/事件/覆盖/水位/receipt/journal/必要视图 invalidation→COMMIT→wake。冲突同 ID 异 digest 必须隔离诊断；未知 commit outcome 必须 lookup durable receipt、核实 store 健康及合法重试，未证状态不得推进水位。commitCorrection 不推进 source checkpoint，guard verified 前不对外暴露；commitObservation 同事务 CAS observation/episode/receipt/consumer cursor/due work，不修改 source facts。业务对象 source event 与个人关注事件分开。

```mermaid
stateDiagram-v2
 [*] --> Prepared
 Prepared --> Rejected: auth / guard / input invalid
 Prepared --> Admitted: verified admission
 Admitted --> ExistingReceipt: same id and digest already committed
 Admitted --> Rejected: digest conflict or stale new basis
 Admitted --> Writing: new valid unit
 Writing --> RolledBack: proven rollback
 Writing --> Committed: durable commit proven
 Writing --> OutcomeUnknown: response lost or I/O ambiguous
 OutcomeUnknown --> Committed: verified receipt exists
 OutcomeUnknown --> RolledBack: recovery proves no commit
 OutcomeUnknown --> Quarantined: store not verifiable
 Committed --> Published: authorized projection after fence check
 Committed --> Suppressed: permission / guard / continuity blocks delivery
```

状态图为可信提交执行观察，不把 Prepared/Writing 当必须 durable 的事务内中间状态；Published 代表可证授权投影发布，不等外部用户已读或通知送达。事务持有期间不等待网络/模型/worker；撤权即时关闭 admission/delivery、与写入协调者线性化持久 fence；已开始且先线性化的提交可以私下完成但旧权限不能新交付。Effect cancellation 不证明 rollback。源故障与全库损坏不同：独立源降级保持其它来源运行，数据库不可信则隔离该所有者，禁止静默 reset。

**DK-B01–07**：Transaction 是薄的类型化领域命令协调（非任意 SQL/回调/通用事务框架）。初代采用分区 materialVersion + resolutionBasisVersion 或更保守的全局 CAS，涵盖空集合/负谓词、插入删除、旧新 membership、策略及跨源候选；不得只检查选中 assertion/对象版本。basis 由可信准备阶段产生，含 ownerIncarnation、相关 partitions/resolutions、checkpoint、fences、guards、policy/semantic version，观察命令含 observationVersion；不信任 Adapter 自报，冲突必须重新读取和计算，不替换版本号重放旧结果。准备/网络/模型/大规模计算在事务外，短事务验证并写入；授权变更、投影更新亦为窄内部命令。源提交/纠偏/观察原子组依上文，授权变更原子写 durable fence/失效记录；大投影可后置但旧 basis 同事务失效。

Command window 有界重试：同 scoped commitId/digest 且当前授权许可先查回执，不能被已推进 checkpoint 误拒；异 digest 隔离；新命令查 owner、window、basis。关闭 window 以前必须处理或明确隔离 outcomeUnknown/未完成义务，关闭不可重开，清理 receipt 后仍拒绝旧命令；历史 receipt 查阅另验权限。正常重启不得复用已关闭窗口，恢复/无法确认连续性废弃旧 handle/window 并生成新 incarnation；旧备份不能作为命令未执行的证明。Commit outcome unknown 先查健康库的 durable receipt，缺失且不能证明未提交则隔离，不盲重试。内部 seq 与 public revision 分离，digest 排除 generatedAt 等非业务可观察变化；同内容/隐藏变化不可直接推进 public revision。

唯一可信 Writer 首选 DSH 管理独立业务进程，fence coordinator、命令准入、事务 owner 同一可信线性化边界。OS 排他所有权、文件 ACL（DB/WAL/SHM/backup）、peer 身份与命令作用域、启动 incarnation、释放/接管证明缺一不可；PID/端口/SQLite 锁单独不能证明安全所有权。Adapter/Mapper/UI/Agent 无文件/SQL 访问，跨进程重验可信主体及 scope，不传可伪造 brand。已知 revoke 先封 admission/delivery，不排普通工作队列；已先线性化的提交可私下完成，旧 scope 不可新交付。revoke ACK 仅 durable fence 验证后。最后 handoff 在可信 sink 边界重新核验，不能 assertCurrent 后 await send；DSH 不具备可证交付边界则该路径 blocked。未知远端撤权按批准证明时效，不承诺瞬时发现。DP-02 与 §15/DD-02、DD-06 联合实证；不提前指定 IPC 库/Windows 锁实现。

##### Effect / node:sqlite 实际集成（2026-12-09；Proposed / 工程实施候选）

基准 `26ed23877f02945a3b7d441f8bacb697585805d1`；复读 GOV003/002、C08（§2–6）、§12、J03、DD01 已有原子组与 DP01–04。用户已确认 node:sqlite 驱动及技术净收益原则；本轮推荐 Effect 4.2 稳定核心用于内部运行编排，原生 node:sqlite + 窄 typed repository 为持久化默认，不为技术同源强制采用 Effect SQL。此细化待确认；不修改原权威接口、rc.2、#10、FR/P2/EP、已有授权。

**1. 收益与实际边界。** [Effect v4 Runtime](https://effect.website/docs/v4/runtime)、[Scope](https://effect.website/docs/v4/resource-management/scope)、[同步 Effect.try](https://effect.website/docs/v4/getting-started/creating-effects) 的成熟机制可复用，避免自行实现通用异步资源框架。当前 [SqliteClient](https://effect.website/docs/v4/api/sql-sqlite-node/SqliteClient) / [Migrator](https://effect.website/docs/v4/api/sql-sqlite-node/SqliteMigrator) 文档标记 unstable；SQL 驱动已提供串行连接、statement cache、WAL、BEGIN IMMEDIATE、备份等，但不能代替业务 fence/basis/receipt/journal 或解除同步查询阻塞。当前文档展示默认 busy wait 5 秒且写连接显式事务即取写锁；不能直接继承这些运行策略作为产品性能承诺。直接 SQL 的窄 adapter 已能承接本轮固定原子组；仅当同一 representative command 的真实对比证明 Effect SQL 能明显降低安全事务/资源/错误处理或迁移维护成本，且全部原预期保持，才替换此私有实现。普通 query template、统一框架外观或小幅行数节省不足以证明收益；不要求为 Kysely/ORM/SQL builder 再做专项。

```mermaid
flowchart TD
 H[DSH plugin supervisor / actual sink gate] <-->|versioned validated DTO| A[Native IPC / application facade]
 subgraph W[One trusted business runtime]
 A --> R[Effect ManagedRuntime / one composition root]
 R --> S[Scoped fibers / bounded tasks / schedule / cancellation]
 S --> D[Domain application / pure evaluators]
 D --> P[Typed trusted command and authorized read ports]
 P --> C[Single transaction and control owner]
 C --> Q[Narrow typed repository / prepared SQL]
 Q --> DB[(node:sqlite)]
 DB -->|committed journal / obligations| J[Reactive coordinator]
 J -->|best effort wake / durable catch-up| S
 end
```

图是运行协作，不改变 §13.6.2 import DAG；实际宿主交付仍经 H2 gate，纯域不 import DB 或 Effect runtime 实现。共享连接不是共享数据权限。禁止可信外部 Adapter/Agent/client 直接持有数据库、generic SqlClient、SQL runner、transaction callback 或任意 branded handle。

**2. 文件和运行机制落点（在 J04 既有 package 内，文件名仅示意，不建新包）。** runtime/composition 持一个 ManagedRuntime、Layer wiring、startup/shutdown；runtime/scheduling 复用 Effect Scope/Fiber/Queue/Schedule/Clock/取消及有界 admission；infrastructure/sqlite 持 Database、migration、prepared statements、错误转换与行校验；kernels/transaction 持唯一受信 command runner 和静态事务组；kernels/authorization 持授权策略、可信 control/fence/guard；kernels/data 持事实/身份/证据/occurrence owner；kernels/reactive 持 journal/dirty/due/consumer progress。领域 application 只调用窄 ports，纯规则仍为纯 TS。Effect 类型只在受信应用编排/infra 使用，公共 facade 保持 C08 Result/Failure、Promise/DTO，SDK 不依赖 Effect；不暴露第二 DI 或数据库框架。原 §14 TrustedTransactionPort 保留四个命令/查询；补充授权变更与 guard release 仍走已设计窄可信 control port，不给领域任意事务 lambda。

**3. 启停及实际事务边界。** Supervisor 启动一个可信 incarnation，先关闭 admission/delivery；验证 owner 排他及 ACL、目标 Node/SQLite source ID/修复、制品与 schema，打开唯一连接，配置并核验 foreign_keys/WAL/synchronous/扩展限制、执行允许 migration，恢复 fences/guards/receipt/dirty/due，并核实当前真实权限后才开放获准 facade。未知失败、迁移异常或恢复不可信时 blocked/recovery-required，不创建空 DB 伪成功。Effect.acquireRelease 适合管理连接生命周期，但 Scope close 本身不能保证所有使用者已经终止；明确先关 admission/本地交付、停止新任务、cancel 并等待/cooperatively drain 运行者，处理已开始 commit 的证据或未知结果，再释放连接与 runtime。父进程退出、非合作执行者、crash 由 supervisor 按 H1/H2/DP02 恢复，不假称 finalizer 在强制终止时必执行。

调用流程：外部 I/O、规则求值与大量数据准备在事务外，可信准备生成 ValidatedReadUnit/VerifiedInputBasis。Effect Fiber 等待有界准入；写入者拿到静态短命令后重验当前许可/控制及 exact digest，进入同一受信连接的同步事务组，不允许 yield、await 网络、模型、IPC、回调领域代码或长计算。对于新写在事务内核实持久 fence/guard/generation/checkpoint/basis，分配内部序列，写该命令的事实/证据/关系/occurrence/coverage/checkpoint/receipt/journal/dirty；旧合法 same-key+digest receipt 在当前权限下先查询并返回安全结果，不因原 checkpoint 已推进重复写；异 digest/已关闭窗口拒绝。COMMIT 可证后才返回成功及 best-effort wake；失败必须按实际 DB 状态确认 rollback 或 outcomeUnknown，不能 catch 就宣称 rollback。同步调用由 Effect.try 等稳定构造封装预期异常（非把所有错误当 defect），用明确的 commit outcome 类型保留错误分类；Effect retry 不盲包整个事务，取消/超时不证明 rollback。接口示意：

```ts
// 私有伪代码，沿原 TrustedTransactionPort / Result / Failure；非已存在或已编译实现。
// 只允许此受信 owner 调用固定同步命令，不把 transaction(fn) 暴露给领域。
const commitReadUnit = (unit: ValidatedReadUnit) =>
  commandRunner.submitReadUnit(unit); // bounded, serialized; Result<CommitReceipt>
// runner 内执行已验证的 static SQL group；资源生命周期与排队由 Effect 管理。
// IPC/facade 只转换安全结果，不能透传 DB exception / SQL / hidden counters。
```

**4. 控制与性能不能依赖框架魔法。** 业务进程使用同步 node:sqlite，Effect Fiber 不等于独立线程，不能抢占已运行 SQL 或同步 busy wait。控制入口/普通命令有独立准入预算；已知撤权或隔离在获准 host/control 入口先关闭相应本地 gate，不在普通采集 FIFO 尾部等待。DB owner 在实际可执行边界优先处理控制、持久 fence 与普通写同序；未获 durable ACK 不宣称全局撤权完成；同步阻塞期间不能承诺实时处理新控制消息，业务进程一旦收到控制立即拒绝后续相关准入/交付。实际 sink 不允许“先查授权再异步 enqueue”的竞态，H2 无真实排序/取消证明则敏感交付 blocked。查询按已批准索引、分页、输入/结果大小、短事务和有界 busy wait/资源预算；不因 Effect timeout 误称已经强制终止同步 SQL。若真实 H3/H5 证明无法满足控制/宿主预算，再评估独立可信 DB worker/分片读取，必须保留唯一事务线性化 owner、ACL/IPC 及当前授权，不能默认加第二 writer。禁止把 node SQLite diagnostics 的 expanded SQL（含绑定值）直接输出；[官方诊断说明](https://nodejs.org/api/diagnostics_channel.html#sqlite) 仅用安全 operation key、耗时、错误类别和经批准指标，原始 payload/凭据/隐藏计数不入日志。

**5. 最小工程验证，不新增任务或门槛。** 沿 H3/DP02/03/04/J05，单个 R-101 read-unit 使用同一固定 schema、输入、独立预期和目标 driver，确认正常提交/同键重试/异 digest/旧授权及 guard/完整 basis/负谓词、BEGIN 前/写入中/COMMIT 后响应丢失、重启 durable journal/receipt、SQLITE_BUSY/FULL/IO、同步长查询及 stop/reload。控制竞态以 H2 实际 handoff 为准；保留既有观察/纠偏原子组及原 37 P2、XCON、FR。记录实际版本/命令/预期/结果/日志与失败分类。若使用 Effect SQL 的同一最小命令能在不改 owner、原子组和 oracle 前提下实质减少维护/恢复成本，可选择该私有 adapter；否则直接使用 node:sqlite，不再扩大 SQL 库比较。只保留一套生产实现，不将两者包装成通用可插拔数据库平台。当前只完成文档/官方 API 核对及静态集成设计，未安装 Effect 或执行 Node26/Windows/真实 DSH、SQL 原子性、取消/并发、资源或 A/B 实测；无独立 Agent 证明，不宣称 Theory Complete/Task Ready。重大决策仍需确认及独立授权。下一步沿 §16/DD03 接续实际 Reactive/Perception 纵向执行链，以持久事实变化到授权观察的业务闭环检验 runtime，不重开驱动或新技术专项。

#### 6.4 数据生命周期和恢复

| 数据种类 | 生命周期 |
| --- | --- |
| 来源材料/证据/正式事件 | 企业允许范围内持久，撤回/纠偏保留合法 lineage；撤权即阻断读写，按授权保留/删除要求执行清理，不能因历史查询复活权限 |
| checkpoint/receipt/fence/guard | 权威运行状态；不可按普通缓存 TTL 删除；receipt 清理必须有可证重试窗口与旧命令拒绝规则，控制状态恢复前 fail closed |
| private journal / authorized delta | 有界保留，按连续消费者水位、未完成义务、企业保留预算计算；超窗显式重取授权 Snapshot，不当作刚发生事件 |
| projection/index/derived risk | basis 失效可重建；旧授权先阻断再清理，不能清除真实 seen/receipt |
| personal state / receipt / due | PER 稳定观察域；重启恢复、当前 fence 与证据重验；规则/角色更新不自动新建 episode，未知时暂停需连续证据的提醒 |
| domain asset/version | T05/T06 独立生命周期、批准及 rollback；已知错误制品不得因回滚再启用 |

启动顺序 schema/format/checksum→验证持久控制与实际当前身份授权→确认 receipt/journal/guard→恢复合法源 checkpoint/消费者→重建授权视图及到期队列→开放 facade；恢复旧备份不能恢复旧权限；不知源连续则历史/当前态，不能重放 live。保留窗口数值、磁盘预算和具体 purge/加密机制须企业授权与负载证据后确定，不以未选定期限替代安全约束。

**恢复安全及迁移（DD-01.C）**：可信控制（fence/guard/批准/window）、企业事实/证据、不可重建个人状态（seen/receipt/确认/Binding/反馈）、运行连续性（checkpoint/journal/consumer progress）与可重建投影索引分别按真实保留义务处理，不机械拆库。备份用一致 Backup API 或等价一致快照，不复制活跃 .db 单文件；加密/ACL/留存含备份及 WAL/SHM，企业要求未证明则不得存储。恢复前闭所有交付，物理完整性不等于权限/业务连续性。旧备份可同时复活旧 epoch、禁用制品、已关闭窗口且丢失较新 seen。当前可信 source/host/grant/制品批准及 guard 必须重新证明，不能信任旧 DB；新 owner/recovery incarnation、作废旧句柄/窗口；如无法证明本地撤销/控制版本未回滚，则相应权限/制品保持阻断直至可信重确认（不能仅依企业 ACL 推翻本地撤销）。不强制中心服务；独立恢复锚点只有在信任域确实不随备份回滚时才有价值，同备份目录文件不能证明抗回滚。RecoveryContinuity=verified/unknown/broken；无法证明源/消费连续性则重采合法基线，旧事件作历史/backfill，个人确认/投递状态未知不自动重发，Binding/策略重新验证，不宣称恢复丢失历史。按独立获准来源逐步开放；跨源聚合依赖不完整时不伪造结论。

```mermaid
flowchart TD
 A[Restore / abnormal startup] --> B[Close admission and delivery]
 B --> C[Integrity / schema / owner check]
 C -->|untrusted| Z[Quarantine]
 C -->|valid format| D[Reverify current authority / artifact / guard]
 D -->|not proven| Z
 D -->|proven| E[New incarnation / invalidate old handles]
 E --> F{Continuity verified?}
 F -->|yes| G[Resume approved checkpoint]
 F -->|no| H[Authorized fresh baseline; history only]
 G --> I[Reconcile personal state and outstanding obligations]
 H --> I
 I --> J[Rebuild authorized projection / open proved capabilities]
```

Migration：版本化静态 SQL、小 typed runner（不建重 ORM）；schema format、private codec、protocol、semantic/rules、artifact、view revision 分离。schema_migration(version PK,migrationId UNIQUE,checksum,appliedAt) 与支持事务的 DDL/数据转换/user_version 原子提交；应用未知/更高版本、缺链/摘要不符或备份失败→blocked。迁移前排他所有权、冻结读写/交付、一致备份；逐版本有界执行、校验行数/引用/业务不变量/索引/格式及授权后才开放；失败回滚或一致恢复并重新检查权限，非事务步骤需独立安全阶段及故障恢复设计，禁止自动降级、静默 reset、清空个人状态。对照 [Syncthing #10278](https://github.com/syncthing/syncthing/pull/10278) 迁移写失败使 reader 永久阻塞/重试唯一键冲突；[#10768](https://github.com/syncthing/syncthing/pull/10768) 触发器禁用时漏计数与 schema 版本；迁移不可只检查 SQL 成功。可重建索引与不可重建个人状态区分。

WAL：限制读事务/分页/模型前释放快照，监测 WAL bytes/pages、checkpoint lag、最长读/写事务、队列/IO/磁盘预算；超预算有界降级或暂停相应采集而非无限积压，保留合法读取或 fail closed。WAL 物理恢复、源 checkpoint、业务 journal 三者独立。日志回收基于必需 durable consumer 水位、最早未完成义务引用、重试窗口及保留/权限要求；仅能删除满足全部条件的连续前缀并原子保存 truncation floor。临时 UI 订阅不阻塞回收，落后重取 Snapshot；持久提醒/纠偏须保留义务或显式恢复降级，不盲推进水位。回收不等于清除历史事实/receipt；TTL 不能重开命令窗口。索引依 §6.2，EXPLAIN 实证后补，不提前建设图/向量/FTS。

#### 6.5 Phase II 审计证据、工程探针与 T-DoD

**证据边界（2026-12-09，执行记录纠正）**：早期对话的 13/14/12 项总数及微秒/容量性能数据，以及上一归档中无法独立核对的额外断言，不计入实际证据。本轮实际使用 Python 3.13.5 / SQLite 3.46.1 临时内存/文件库重新执行，以下为工具输出核实的局部结果；非完整生产 DDL、真实宿主或正式 WAL 修复版本验收：
- STRICT assertion(p,slot,id,value JSON) + head/membership 复合 FK：拒绝跨 p/错误 slot head；A 支持 v2、B 支持 v1，删除 A membership 后 head join 无合法匹配，历史三行保留。
- 临时文件 WAL、synchronous=FULL；独立 Python 子进程 BEGIN IMMEDIATE 后写 fact/receipt/journal，os._exit(13) 于 COMMIT 前后三表计数分别全 0/全 1；主连接持有 BEGIN IMMEDIATE 时另一连接写事务返回 SQLITE_BUSY。不是 OS 排他安全/整机断电证明。
- 关闭自动 checkpoint，旧 control(epoch=old,window=1,seen=0) checkpoint 后更新为 new/2/1；活跃主库单文件副本读旧值，Backup API 读新值，旧备份 integrity_check=ok 仍为 old/1/0。迁移 DDL+user_version rollback 恢复无表/0。
- 尚未在本次执行中验证 JS/Python codec 完整交叉回归、basis 原子更新、迁移成功路径、长读 WAL 回收、磁盘满/IO 故障、生产驱动与抗回滚。探针脚本为临时命令，未提交完整可重复验收资产；DP-01–04 仍开放。
- 现有 Windows 实证：[ADR 0001](../../adr/0001-sim03-production-stack.md) Node24.16.0/SQLite3.53.0/pnpm12.18.0 仅 SIM03 切片；生产实际 sqlite_version、适用修复与版本维护、BigInt、离线分发、真实 DSH 路径需 DP-03。Syncthing 迁移 PR 和现有 SIM03/历史 exchange.py/resolution.py 为源码证据，非 WorkNerve 正式验收。

| 探针（非新 Issue） | 前置 / 独立预期与失败判据 | 责任接缝 / 状态 |
| --- | --- | --- |
| DP-01 Protocol Compatibility | 固定 rc.2/C08 及实际消费者清单、历史参考 oracle；9 个集合 put/remove、Unicode/缺失/大整数、重复/异 digest、base mismatch、非+1 revision、旧 codec/epoch；每个记录键与完整 Snapshot 闭合一致；混用或静默改身份、旧基线仍可增量即失败；兼容 ADR+新授权 Snapshot 迁移 | Data/Context/C08；设计准入已批准、兼容工程验证 Open，未关闭前不宣称 Delta Ready |
| DP-02 Runtime Ownership | 真实 Windows/DSH 进程、可信 peer/文件 ACL；并发启动、崩溃接管、旧 incarnation、撤权先后、持久 fence 写失败及重启、在途 Agent handoff/旧缓存；只一个可信所有者、旧命令/交付拒绝、revoke ACK 有持久证据；任一越权即 Blocked | DD-02/05/06/Host；Architecture Risk |
| DP-03 Persistence Reliability | 合规实际驱动、版本/离线安装、BigInt；完整 DDL/复合 FK/版本/成员及 authority oracle；kill 前后、receipt unknown/window 回收、SQLITE_BUSY/FULL/IO、迁移失败/未知版本、WAL 备份、旧备份/控制与个人状态回滚、重启复验；事实/水位/回执全有或全无；任何旧权限/禁用制品复活、静默丢失/重发/重置即失败 | Data/Transaction/Authorization/Integration/Perception；Probe Required + Architecture Risk |
| DP-04 Realistic Workload | 原 P2 500 需求及 1k/10k/100k entity 合成密度、真实关系/Assertion/Evidence、并行采集/Context/DSH 生成、长期读写；EXPLAIN、p50/95/99、RSS、event-loop、WAL/队列/磁盘/长读、资源/故障恢复；按既有 P2/FR/EP 及批准预算，不编造阈值；越权、失效投影、失控积压、超既定预算即失败 | Data/Reactive/Context/Host；Probe Required |

执行交接证据：独立 oracle 固定于被测实现之外；提交 SHA、环境/驱动/源版本、完整命令/fixture、输入与预期/实际、失败/跳过/限制、故障日志与查询计划；先通过合成局部测试，再真实获准宿主/来源验证，独立审查及用户验收。上述探针是审计验证边界，不自行激活 Issue；DD-02/06 读取此 §14 共享约束，不另建竞争性事实/权限恢复规则。Data 方向与薄事务协调已确认，生产驱动/IPC、ABI 与恢复抗回滚尚未锁定；图/向量/通用 ORM、分布式事务及中心服务 Deferred。 

| T-DoD | 当前审计结果 / 退出条件 |
| --- | --- |
| TD-01 | 范围已明确，Connected Perception 与后续接缝，FR/P2/EP 不变 |
| TD-02 | 结构方向确认，跨域 owner/宿主拓扑待 DP-02 与 DD-02 联合证明 |
| TD-03 | Open：DP-01、完整 schema/命令及跨域接口回归，不能以示意 DDL 冒充可执行正式 schema |
| TD-04 | Open：DP-02/03 恢复、撤权、owner 及 unknown outcome |
| TD-05 | 业务样例/实际参考反例及局部验证已具备，未作真实企业验收 |
| TD-06 | Open：DP-01–04 可复现独立测试与原 FR/P2/EP 映射，正式验收未运行 |
| TD-07 | 方向经用户确认并归档；上述重大缺口未关闭，不标 Theory Complete/Engineering Ready |
| TD-08 | 本节为唯一 DD-01 设计入口及交接索引，已固化候选与未决证据；最终独立接手核查、依赖/任务重组与用户退出确认仍 Open |


<a name="dd-02"></a>

## 15. DD-02 Authorization Kernel 与授权数据投影详细设计（Reviewed / working baseline，2026-12-08）

**现行约束（工作基线；AK-A01–07/B01–08/C01–09/D01–08 软件细化已纳入 J06 基线）。** 薄授权内核只有 Identity/Proof、Grant/Policy、Scope、Fence coordination 四类逻辑职责，与 Data/Transaction 共用可信线性化机制。权威为 [T05 A04/A05](../../INTEGRATION-LIFECYCLE.md)、[C08](../../adapter/T02-INTEGRATION-CONTRACT.md)、[CTX-04](../../BUSINESS-CONTEXT.md)、SEM-005/007A、PER-002/005、ED06/07；J03 约束共同控制和交付。源许可、资产信任、采集、消费和实际交付分别判定。当前不建通用 IAM、ACL 镜像、中心 PDP、通用委托、写权限或审批引擎；Cedar/OPA/OpenFGA 不作默认。未证 host sink 阻断敏感交付。

[原审议过程及基准](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/KERNELS.md#15-dd-02-authorization-kernel-与授权数据投影详细设计reviewed--working-baseline2026-12-08)。

### 1. 权威及执行边界

分布式权限来源 + 统一确定性 Policy Evaluator + 多处 PEP + 实时已知失效协调。Asset access、Acquisition、Local consumption、Agent delivery、未来 Operation 各自独立；按操作取适用必要条件交集，不能将所有五项机械求交，也不允许通过资产、角色、业务关系、绑定或模型建议扩权。与 §8 对应，采用类型化 TS 判定作为首选，Cedar/OpenFGA/OPA 后置为实际复杂度驱动的可替换实现；无新依赖安装。

```mermaid
flowchart TD
 E[Source ACL / verified source account] --> I[Identity Resolver / Resource Resolver]
 A[Asset authority / approved immutable release] --> G[Grant Manager]
 H[DSH trusted caller / actual session and turn] --> I
 D[Destination / retention policy and actual route] --> P[Policy Evaluator]
 I --> P
 G --> P
 P --> S[Scope Factory / opaque attenuation]
 F[Fence Coordinator / current epoch generation guard] --> S
 S --> R[Adapter ReadPort / credential broker]
 S --> T[Transaction commit]
 S --> C[Context query / cache / subscription]
 S --> V[Perception delivery]
 S --> B[Agent delivery guard]
 F -.invalidate.-> R
 F -.invalidate.-> T
 F -.invalidate.-> C
 F -.invalidate.-> V
 F -.invalidate.-> B
 C --> W[Workbench / professional UI]
 B --> M[Approved DSH consumer]
```

实际职责：Identity Resolver 从可信 host principal 及 Broker 获得真实 source account/issuer+subject 或已核实稳定源账号；Resource Resolver 定位精确 authority/resource/operation 与证明条件；Grant Manager 管本地持续许可/范围/用途/到期及版本，不自造 source ACL；Policy Evaluator 纯确定性输入→allow/deny/unknown；Scope Factory 只签发/收窄私有能力句柄；Fence Coordinator 持有 C08 epoch/generation/guard 等当前栅栏并协调 durable owner。Broker 只在受信执行边界解析秘密，Adapter 得到受控 operation port，不得得到自由网络权限或原始 token。宿主声明 scope、会话 ID、用户/Agent 自报字段不当作企业权限。具体源 ACL 验证依据获准端点/当前账号真实返回及支持的授权 API，不假装可枚举完整企业 ACL；来源不具备必要验证能力则 unknown/blocked 或按明确允许的缓存政策降级。

### 2. 记录、输入及决策契约

沿 DD-01.2 已有 authorization_partition/control_fence/knowledge_guard，不再定义第二份 fence。补充私有记录字段/所有权（类型/表名候选）：

| 记录 | 关键字段及 owner |
| --- | --- |
| local_principal | verified principalRef, workspace, trust origin, state/version；宿主身份适配，不以显示名等价 |
| account_binding | T05 AccountBinding 的 authorityRef/subjectRef/sourceInstanceRef/securityDomain/credentialRef/evidenceRef/state/version/verifiedAt；Integration/Identity |
| grant_record | grantRef, principal/account binding, resource authority + allowed selector/fields + operation, purpose, permitted destinations/retention, approved artifact/operation where applicable, evidence, validity, state/version；Authorization；资产/业务/外发 grants 独立 |
| authority_proof | proofRef, exact actor/resource/operation scope, provenance, observedAt, validUntil or revalidation policy, coverage/quality, binding/version；source/asset/host evidence，不能由 Mapper 自报 |
| control_fence | DD-01 (p,instance,scope) epoch/generation/state/version，独立 guard group/version；当前控制记录 |
| decision_audit | authorized diagnosticRef, operation class, safe decision outcome, policyVersion/proof refs, time, retention class；最少脱敏信息，禁止记录秘密/隐藏对象/完整 payload；是否持久依批准 |

grant_record 是本地授权约束和可信来源证明引用，不是复制企业 ACL 的权威目录；source proof 不能因本地 grant 扩大权限。principal/账号绑定改变、credential rotation、grant 版本、scope/目的地变更分别触发相关失效；同账号轮换可保持稳定身份但必须重验，账号切换采用新分区/基线，不复用旧数据/游标。现有 C08 scope identity 与 observation identity 不因 epoch 变化变成新业务 occurrence。

```ts
type Check = 'allow' | 'deny' | 'unknown';
type Decision = { kind:'allow'; scope:VerifiedReadScope }
  | { kind:'deny'|'unknown'; diagnosticRef?:string };
interface AuthorizationPort {
  authorize(caller: VerifiedCaller, intent: ReadIntent): Promise<Decision>;
  attenuate(parent: VerifiedReadScope, restriction: ScopeRestriction):
    Result<VerifiedReadScope>;
  assertCurrent(scope: VerifiedReadScope): Result<CurrentBasis>;
}
interface DeliveryGate {
  // trusted sink admission only; no public arbitrary callback execution
  admit(prepared: PreparedDelivery, sink: VerifiedDestination):
    Promise<Result<DeliveryReceipt>>;
}
```

VerifiedCaller、VerifiedReadScope、PreparedDelivery 和 VerifiedDestination 为 trusted runtime 私有不可序列化/伪造能力；如模块私有 WeakMap 绑定不可变元数据及 runtime incarnation，不能只用 TS brand。跨进程重新验证 peer 与调用资源、重建作用域；不得传外部对象声称 epoch/grant 已核实。scope 绑定 principal/account/partition set、resource selector、field/relation/evidence access、操作/用途、真实宿主执行锚点及 binding version（仅 Agent）、目的地/保留、适用 policy/semantic/proof version、当前 fence vector、validity、budget。attenuate 只能收窄集合/操作/目的地/时效/预算，不能换主体、扩大 proof、重新取得权限；不支持的 selector containment 无法证明则拒绝。内部作用域句柄不存数据库、不传前端、不直接暴露给 SDK。预算由可信配置与调用申请的较小值决定。assertCurrent 检查现已掌握的状态与 proof 时效；需要在线重新验证时回到 authorize，不能靠本地 TTL 声称远端权限实时。

判定算法：①可信 caller/operation/resource/purpose schema；②确定本操作需要的 checks（来源实际 ACL、账号绑定、适用 grant、当前制品/guard、当前 proof、消费/目的地政策、Agent 绑定）；③任何适用 deny→deny，缺必要证明/错误/过期/未知→unknown（均拒绝该操作），仅全部 allow→allow；④在当前 fence 下签发最窄 scope，使用与送达边界重验。资源不存在/未授权外部使用安全统一结果，不暴露 internal reason 或隐藏资源存在性。合法持续许可不逐次人工弹窗：连接/权限扩大/实际目的地变化需要新许可时确认；源拒绝不得通过再次同意覆盖；一般同步/查询/重算仅自动检查。未来 write/action 操作未授权默认 deny。

#### Phase II-A 候选：身份、证明、持续许可及收窄（AK-A/B）

本地可信 principal、source account、Adapter instance、Agent caller、business person 五类身份独立；source identity 绑定 authority/subject/source instance，显示名/邮件/业务负责人不作为安全身份。复用 T05 AccountBinding，状态 Unverified→Verified→Revalidating→Verified/Unavailable/Revoked/Replaced；同账号凭据轮换重验及栅栏失效，不改变稳定分区；不同账号建立新分区，不迁移旧材料/游标。重新授权不复活旧 handle。状态为运行行为，不要求新增全部持久枚举。

权限证明方法为 explicit-check、authorized-read、verified-browser；均绑定真实账号、来源实例、resource selector、operation、field scope、evidence、observedAt、validity/revalidation、binding version、accessEpoch。P2/P3 仅在已审核且核实执行访问控制的操作语义下证明实际获准读取，不证明完整 ACL 或持久消费；HTTP 200、登录页面、匿名回退、scope 自报均不足。先按可信账号、连接许可及批准 ReadPort 发起有限采集，再验证结果形成精确 proof，随后检查存储/派生/本地消费/实际 Agent 目的地政策；不循环要求读取前存在仅由本次读取形成的证据。不把 404/401/403/429 直接等同删除/撤权，按来源语义；已知撤权立即阻断，未知远端变化按获准证明时效，断连只允许明确获准缓存。Builder 提出方法、端点/负例、证明覆盖；独立 Validator 与可信 Runtime 审核，不允许 Adapter 自批。对照 OIDC [Core §5.7](https://openid.net/specs/openid-connect-core-1_0.html#ClaimStability)、[GitHub REST troubleshooting](https://docs.github.com/en/rest/using-the-rest-api/troubleshooting-the-rest-api)、[RFC 9396](https://www.rfc-editor.org/rfc/rfc9396)；不引入协议/库。

```mermaid
flowchart TD
 I[Verified principal and source account] --> A[Approved read operation and connection grant]
 A --> S[Source enforces actual access]
 S --> P{Verified response and semantics}
 P -->|yes| E[Exact authority proof]
 P -->|unknown| B[Block or approved bounded cache]
 E --> G[Applicable complete grant rules]
 G --> C[Verified narrow scope]
 C --> D[Acquisition / persistence / projection / delivery checks]
```

Grant 的每条规则是完整相关元组：resource selector × operation × field × purpose × destination × retention，绑定 principal/workspace/account/asset（适用）、validity、approval receipt/version。不同规则不能拆维度再做笛卡尔积；允许合并已分别验证的完整原子许可，不得借组合生成新操作。例：R1/title/UI 与 R2/schedule/M1 不允许 R1/title/M1。支持 exact/resource set/project/verified relation scope 等有限选择器；动态新增对象仍需当前来源证明，包含关系不可证则拒绝。必要 checks 仅全部 allow 才允许；deny/unknown/错误均阻断；源拒绝不能由用户批准覆盖。低频确认：持续许可覆盖的后台同步、查询、相关新增对象、工具调用自动检查；新增用途/范围/目的地/期限扩张才由可信 UI 展示精确差异，确认绑定 proposal digest、expected version、真实 caller/current policy，CAS 提交；拒绝/撤权不循环请求。Scope 收窄保留原规则维度关系、主体/fence/anchor/有效期；子 scope 共享原子预算账户或可信预留，不复制预算，跨进程不传 handle。预算失败不授予新权限。Approval 不得由 Agent 自行完成。

### 3. 授权投影算法与接口

```mermaid
flowchart TD
 Q[Verified caller / bounded query] --> S[Scope and current fence]
 S --> B[Consistent local read basis / approved partitions]
 B --> O[Filter visible objects and properties]
 O --> A[Trusted SEM authority resolution and evidence constraints]
 A --> G[Construct allowed vertices and edges / closed references]
 G --> T[Bounded traversal / search / aggregate]
 T --> V[Schema-safe authorized projection]
 V --> C[Version / digest / cache / safe continuation]
 C --> D[Current fence and actual sink recheck]
 D --> U[Authorized consumer]
```

步骤详化：1. 入口声明精确 capability、selector、操作，解析可信 caller，签发 scope；2. Data Reader 获取一致本地事务切点，分区内可读材料及授权证据，依 T05/C08 当前 proof；不同源质量/时间独立，非源间原子快照；3. 可信 SEM-005 依据属性及候选完整性解析权威，若正式权威证据不可合法使用，只返回获准且策略允许的降级或 unknown/省略，绝不因过滤隐藏权威而自动提升次权威；需要权威判断的私有材料只在获准可信解析范围使用，不为客户端任意遍历；4. 在已获准实体、字段、边、contextRefs/证据和引用闭合条件上构造授权子图，先授权再 BFS/recursive query、排序、计数和聚合；隐藏中间节点不允许成为桥，必要字段缺失致 rc.2 不合法时抑制该对象及相关引用，或用合法 unknown 表达；禁止生成假的 placeholder/ID 数量泄漏；5. 依据业务 query 与预算选最小字段/证据，校验闭合 Snapshot/Delta；6. 当前 scope/fence/guard/route 再验，进入消费 gate。普通读取、缓存、分页、订阅和 Perception 使用相同合法底座，不在 UI/Agent 重新鉴权或升权。

公开 capability DTO 沿 CTX/PER 与 rc.2，内部使用 §14 AuthorizedFactReader + ContextReadPort；禁止任意 SQL 或暴露 raw journal/原始 Adapter cache。continuation 为可信 opaque continuation ref（或经认证的等价实现），绑定真实 caller、scope、selector/order、基线、fence、目的地、剩余预算和 expiry；每页重验，失败重取合法 baseline，不可伪造 offset 访问其他分区。Context 的 cache key 包含可信 partition set、projection spec、字段、用途/目的地、binding version、policy/semantic version、proof validity/fence、basis；只有已证明等价 scope 才共享。缓存命中、派生搜索、计数、风险及诊断均不能旁路授权。禁止以全局 revision、私有 dirty 数量、隐藏对象的详情或错误消息泄漏数据；不宣称消除所有微观时间侧信道，真实安全要求与性能需实证。

视图 publication：internal journal 仅可信 wakeup/恢复；对外只有合法 Snapshot/Delta。public revision 仅在该授权视图可观察有效内容变化时推进，内部时钟/commit_seq 变化不直接进入 digest。scope/fence/guard/compat 失效独立于普通 revision；已知失效先阻断旧读与交付，不为了维持 revision 连续继续提供旧数据。隐藏变更且可证明授权结果不变不推送；无法证明安全则保守 invalidate，用不泄漏内部原因的控制结果重取获准基线。订阅 initial snapshot+delta base 校验；订阅每次发帧前检查当前 scope，队列按 scope 隔离，溢出/缺口不发送原始日志，重新 authorize/resnapshot；无证明实时连续性不得制造 live event。客户端取消/重连重新建 scope；撤权尽快通知受管 UI 清除旧数据，断线或授权证明过期时停止展示要求实时许可的数据，不承诺召回离线已保存副本。

#### Phase II-A 候选：授权派生及隐藏世界等价（AK-C）

Data 负责有权限的 resolution scope 内正式权威解析，消费者投影不可因隐藏权威而升格低权威；没有合法解析输入则 unknown/省略，不能假设后台全域权限。Context/Reactive/PER 共享 AuthorizedFactReader 底座。Schema-aware 投影覆盖九个 C08 集合、字段、sourceRefs、Assertion/Resolution/Evidence、Relation/contextRefs、Event/related、Coverage/cursor、诊断等；必填字段不获准且无合法 unknown 表达时抑制记录并闭合依赖，不伪造占位；rc.2 validator 仅为结构/语义检查，不能代替授权。关系两端、边、上下文及必要证据均获准后才遍历；先授权后排序、搜索、计数、分页。缓存按可信主体/工作区/分区、完整投影与用途/目的地、策略/语义/绑定、proof validity/fence、material basis 隔离，仅证明等价才共享。

派生值只用当前授权输入及明确 coverage；没有可见失败不等于全局正常。独立源正式且获准的聚合风险可展示其合法内容，不自行利用隐藏事实释放新信息。派生基准含 authorized view/input basis、rule/version、coverage、evaluatedAt、fence；首代粗粒度 view/partition 失效即可，不造通用血缘平台。隐藏变化不推进公开 revision，不触发 +1、呼吸动画、风险、dirty hint 或泄漏私有计数；内部失效与消费者可见变化分离。无法证明当前合法性时阻断旧投影并取合法基线；内部保守重算不得直接显示为业务事件，控制消息也须检查隐藏世界等价。尚不承诺消除所有微观时间侧信道。

独立测试固定获准输入/公开覆盖/策略/时钟，将隐藏 DEP-7 改为失败、成功、运行中或不存在；合法 Snapshot、关系、风险、计数、分页、提醒、订阅及公开 revision 相同，除非存在独立获准事实变化。另测隐藏中间节点、被隐藏权威、LIMIT 后过滤、证据字段及跨目的地缓存。

### 4. 撤权、并发与 Agent 交付

```mermaid
sequenceDiagram
 participant S as Source authority / Control
 participant F as Fence Coordinator
 participant R as Adapter / worker
 participant T as Transaction owner
 participant C as Context / projection
 participant G as Verified delivery gate
 participant U as UI or DSH consumer
 S->>F: Known revoke / grant expiry / guard invalidation
 F->>F: Close admission and affected delivery gates
 F-->>R: Cancel and invalidate old scope
 F-->>C: Invalidate views / subscriptions / due and intent
 F->>T: Serialize durable fence change
 Note over T: A commit already linearized before revoke may finish privately
 T-->>F: Durable fence update verified
 C-->>U: Safe invalidation / remove managed old view
 R->>T: Old result with stale fence
 T-->>R: Reject new commit
 C->>G: Previously prepared payload
 G-->>C: Block stale delivery
 Note over F,G: Reauthorize and rebuild fresh baseline before opening
```

已知撤权先关闭相应准入/交付，不能排在普通采集/响应式队列后；fence 协调者与事务 owner 同可信线性化边界。若写事务先线性化，可以私下提交但不能以旧 scope 新交付；若撤权先线性化，旧提交必须拒绝，checkpoint 不推进。revoke ACK 只在持久 fence 更新已验证后；失败继续 fail closed，启动先证明当前授权、guard 和恢复状态，旧 DB/备份不作为独立有效权限凭证。新账号/重授权生成新的当前 scope，旧 handle 永不因 regrant 复活；跨进程不能把异步通知当即时全局撤权，需实证 owner/gate 协议，未证路径 blocked。未知远端撤权按来源可用证明、企业允许的 freshness/lease/cache 策略，过期/无法验证必要权限时阻断，不要求每次本地读都联网，也不承诺远端瞬时发现。

交付 gate 线性化的是 WorkNerve 可控制的最后不可逆 handoff，而非模型实际理解/网络物理接收。在当前 fence 下确认 trusted sink/route/retention；若检查之后仍有 await、宿主队列、lazy send 或路由变化，则在实际 handoff 前再核验或使用已证明的原子 admission/取消协议；不能以 assertCurrent(); await send(...) 冒充原子交付。若宿主没有可验证边界/保留策略，相关敏感路径拒绝，Workbench 合法本地查看仍可用。不能把 Effect cancel、关闭 UI 或删缓存当撤回已交付内容。沿 CTX-04 用户已确认责任边界，不接管宿主历史/全模型请求、不编辑 DSH 历史；不允许源要求历史撤销/禁止再传输而宿主无法满足的数据交付。receipt 区分 prepared/accepted by host/observed delivery/unknown，仅记录已证阶段；未知不盲目自动重发。模型调用在固定 turn scope 内，绑定切换影响下一合法执行；动态 Context dirty 不主动唤醒模型。

#### Phase II-A 候选：交付语义与宿主边界（AK-D）

B1 为 WorkNerve 最后可控不可逆 handoff；B2 宿主接受/持久历史；B3 实际模型请求。三者不等同。PreparedDelivery 私有基准绑定 deliveryId、principal/workspace、session/turn/binding version、真实目的地及保留政策、fence/view basis、payload digest、expiry。所有必要条件在实际 B1 顺序化复查，不传可伪造票据，不使用 check-then-await-send 冒充原子性。IPC 询问或撤权广播单独不能保证原子性；可比较 Core 控制交付、可信 Host 原子 admission/取消协议、调整可信拓扑；真实宿主无法证明则禁止相应路径，不降低 FR-08/10。Native Tool 按需消费优先，pre-step 自动上下文仅条件启用；队列注入不是已交付。固定通用工具引导不含敏感业务事实；业务更新提示仍需许可。

```mermaid
stateDiagram-v2
 [*] --> Prepared
 Prepared --> Suppressed: invalid basis
 Prepared --> Attempting: admitted and durable intent where required
 Attempting --> AcceptedByHost: verified acceptance
 Attempting --> Suppressed: proven not delivered
 Attempting --> OutcomeUnknown: lost result
 OutcomeUnknown --> AcceptedByHost: trusted evidence
 OutcomeUnknown --> Suppressed: proven non-delivery
 AcceptedByHost --> DeliveryObserved: separately proven
```

未知 outcome 不自动重发；已接受的副本与 DSH 后续 retry/resume/fork/compaction/route 由 CTX-04 宿主治理边界处理，不声称召回、不编辑历史、不建全局代理。实际目的地含 provider/endpoint trust domain/tenant/retention 等可证标识，不按模型名授权。当前绑定变化不撤销独立采集；旧 turn/范围不得继续新交付，历史归因仍保留。恢复见 §14：启动先验当前 fence、guard、信任及连续性，旧备份不能证明未撤权。

固定 DSH 源码证据：[pipeline.ts finalizer/observer](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/core/tools/src/pipeline.ts#L527-L546)、[post-execute](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/core/tools/src/pipeline.ts#L611-L648)、[batch.ts Session append](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/core/tools/src/batch.ts#L255-L258)、[agent.ts pre-step modelSelection](https://github.com/deepseek-ai/deepseek-harness/blob/da0d9842537f4ce472691d53ad9467eaa5a0b0a8/packages/core/agent-loop/src/agent.ts#L298-L301)。同步 finalizeContent 是探针候选，非已证 B1；tools/result 是观察而非撤权拦截。未验证实际安装 DSH/IPC/最终 handoff。

**NextGen 订阅与重新授权。** [工作区视图](../../../packages/worknerve/src/composition/nextgen.ts)固定打开时的主体和授权代次。撤权终止旧订阅；重新授权后必须创建新视图，旧查询、订阅及在途采集不能沿用新授权。若在收到 `invalidate` 的回调内撤权，旧订阅可以已经知道版本变化，但不得再收到该版业务快照。已提交的版本仍由 DD-01 管理。后续仅按当前权限读取，不能为确认上次操作而向旧调用者补发结果。见[交错复验](#nextgen-observe)。

### 5. 文件结构（承接 §13，不新增包）

```text
packages/worknerve/src/
  kernels/authorization/
    domain/
      identity.ts
      resource.ts
      grant.ts
      policy.ts
    application/
      authorize.ts
      scope-factory.ts
      fence-coordinator.ts
      revoke.ts
    ports/
      authority-proof.ts
      grant-store.ts
      verified-caller.ts
      delivery-gate.ts
  domains/integration/       # account binding, approved assets / instances
  domains/context/
    application/
      query.ts
      projection.ts
      traverse.ts
      subscribe.ts
      continuation.ts
    ports/                    # authorized fact reader / view store
  kernels/transaction/        # same owner fence + commit
  infrastructure/credentials/ # Broker implementation / trusted backend port
  infrastructure/persistence/ # control / view repositories
packages/dsh-plugin/src/backend/
  caller-adapter.ts
  model-route.ts
  delivery-guard.ts
```

文件名示意；Credential Broker 的业务约束归授权/接入，具体 host secret backend 由宿主适配注入；kernel/domain 禁止 Effect/DSH/IO，application/runtime 可用 Effect 候选；不得导出 trusted container/handle 给 UI/SDK。跨模块操作走窄 owner ports，不用通用 service locator。固定 §8 源码证据仍有效；现行 SIM03 runtime L119–177 已有 authorize callback、scope/source/epoch 与 commit 前重查，但不是完整字段/目的地 ACL、durable fence/gate 或真实宿主实证。

### 6. 贯穿样例与独立验收

合成 REQ-050：同一批准 Adapter，用户 A 获准需求与 DEP-7 部署，用户 B 仅获准需求标题和排期。B 不可通过隐藏 edge、计数、风险提示、订阅 revision 或低权威替代发现 DEP-7；若有获准独立风险事实可呈现其允许内容，但不反推隐藏来源。A 当前许可本地阅读但禁止模型 M 外发：Workbench 可用，Agent 只允许安全工具引导或拒绝该数据；切换至获准 M2 且实际历史治理符合政策时，在固定 scope 最小消费。A 在准备上下文后被撤权：阻断未交付结果、旧 commit/订阅/延迟 intent；B 独立继续；重新获准后重新验证 baseline，旧 scope 不能复用。权限有效时不重复弹窗。未来系统级 Adapter 关联需求不产生生产 DB 执行权。

沿现有 C08/T05 ID-01–10/CTX/PER/FR 验收：伪造 caller/handle/continuation/approval；同名不同账号、轮换/切换、未知来源 proof、资产许可不等 source；字段级过滤、隐藏中间节点、闭合 schema、权威降级不升权；cache hit/分页/订阅/due/worker 与 revoke 竞态、崩溃前后持久 fence、重授权旧 scope；无权限与不存在外部安全一致；实际模型 route/retention 变更和 host handoff 未证阻断；已交付不声称召回；合法连续调用零额外人工确认；未经授权 action 拒绝。

**Phase II-A 证据及退出（待确认）**：此前对话报告的 A/B/C/D/E 断言总数及旧 JS 断言缺少独立可复核脚本/日志，不作为实际验收证据。2026-12-09 联合审查真实运行 Python 3.13.5 简化元组探针：R1/title/UI 与 R2/schedule/M1 共 8 种组合，精确匹配仅允许 2 项；该测试仅验证示例规则，不是正式授权实现。§16 记录同次 SQLite 持久消费探针。独立验收组 AT01–14：身份/精确 proof/持续许可/禁止维度交叉/Scope 总预算/确认 CAS/全记录投影/权威不升格/授权关系与分页/隐藏世界等价/撤权竞态/恢复/实际目的地/未知交付。复用 FR-08/09/10、C08、T05、CTX/PER 原验收；不新增发布门槛。AK-R01（来源证明，DD05/08 Probe Required）；AK-R02（真实 DSH 原子交付、IPC/owner，DP-02 Architecture Risk）；AK-R03（完整 rc.2 投影、派生及订阅，DP-01/04 + DD03/04/06 Design Gap/Probe Required）。TD01/05 静态方向具备，TD02–04/06–08 Open（跨域契约、独立 oracle、实际探针、用户批准及交接）；不宣称 Theory Complete 或 Engineering Ready。无新依赖、代码或任务授权。



<a name="dd-03"></a>

## 16. DD-03 Reactive Kernel 响应式业务内核详细设计（Reviewed / working baseline，2026-12-08）

**现行约束（工作基线；RK-A01–07/B01–09/C01–09/RK-01–14 软件细化已纳入 J06 基线）。** 以 C05/C08、PER-003/004/005、CTX-04、J03 为权威。持久 Journal + 显式影响范围 + 对象级局部纯重算为首选候选；安全回退为获准 scope 重算，属性/谓词级优化依证据。运行机制以 §12 现行 Effect stable core 优先验证、原生 Node/TS 对照为准；TanStack DB 仅合法可重建投影的有界优化候选。Shared Runtime 拥有生命周期/并发/clock，Reactive 拥有变化协调和重算义务，不吞 occurrence。当前不建动态 DAG、通用工作流/流平台或双运行框架，未来任务/系统/执行只留 evaluator 接缝。

[原审议过程及基准](https://github.com/LordVenatagon/dsh-worknerve/blob/806401e6f3f2e77822ce752bfed970e695c59962/docs/architecture/software/KERNELS.md#16-dd-03-reactive-kernel-响应式业务内核详细设计reviewed--working-baseline2026-12-08)。

### 1. 运行职责、通道及技术边界

```mermaid
flowchart TD
 F[Committed facts / formal events] --> J[Trusted durable change journal]
 H[Verified host activity evidence] --> J
 J --> C[Change Coordinator / authorized basis and progress]
 Q[Coverage / quality / policy / profile / role change] --> C
 T[Clock / due work] --> I
 X[Authorization / knowledge fence] -->|priority block| C
 X -->|cancel and invalidate| I
 subgraph RK[Reactive Kernel]
 D[Dependency Index]
 I[Impact Resolver / Invalidation Engine]
 S[Evaluation Scheduler]
 U[Due Queue]
 B[Basis Validator]
 D --> I
 I --> S
 U --> I
 S --> B
 end
 C --> I
 S --> E[Domain Evaluators: Context Change Index / Perception / later domains]
 E --> B
 B --> A[Owned domain transaction: result / dependency basis / progress / intent]
 A -->|replace dependency set / due work| D
 A --> U
 A --> V[Authorized view publication]
 A --> N[Delivery intent / independent receipt]
 V --> W[Workbench / professional surfaces]
 V --> G[Agent context at safe step or explicit query]
 N --> L[Final delivery gate]
 X --> L
```

图为运行时协作，非 import DAG；Host evidence 必须先经 Binding/可信提交，不能任意发原始 host event 进入正式流。Kernel 拥有 dependency keys、失效、调度、版本和 due 机制，不拥有风险、感知规则、事件身份、审批、业务事实或外发权威。Context/Perception 各自拥有消费者进度、应用求值及提交语义。Effect Scope/Fiber/Queue/Schedule/Clock/Stream 候选提供通用执行，TanStack DB 仅在已授权纯集合 join/filter/aggregate 有收益时选用；复用 §7 固定源码及 §12 A/B 实证，不再造通用异步框架，不以库内队列代替可靠日志。Rust 按实际批量计算瓶颈引入。

| 通道 | 可靠性和合并规则 |
| --- | --- |
| Source hint | 只唤醒已批准采集；可去重/丢失，由 reconcile 恢复，不证明事实 |
| Trusted journal / canonical occurrence | 已提交私有变化；事件身份独立，保留到满足有界恢复义务，不能 sliding queue 丢失；journal 不直接发客户端 |
| Dirty / due / wakeup | 可合并同一计算键到最新基准；必须保留持久恢复依据，不用内存已入队当消费完成 |
| Authorized Snapshot/Delta | C08 baseRevision / epoch / lineage 严格核验，缺口重取 baseline；隐藏变更不驱动公开 revision |
| Delivery / UI | 个人意图和回执由 PER 持久保存；交付复查 fence；DOM 渲染可合并丢帧，不能吞正式事件或伪造已读 |

### 2. 计算身份、依赖索引和精确失效

`EvaluationKey = [verifiedConsumerScope, evaluatorId, stableSubjectRef, targetKey]`，evaluatorId 是稳定批准规则标识，不是本次运行/版本；计算身份、正式 Event occurrence、PER observation/episode/receipt 身份独立。Scope 绑定当前授权分区、用途与操作，非 UI 路径；PER observation scope 跨可证明同一人同一观察目标的视图复用身份。配置/语义版本是 basis，不通过改变版本制造新事件。目标/消费者退出时注销依赖与待评，保留合法历史义务。

| DependencyKey 类型 | 失效条件 |
| --- | --- |
| entity / property | 当前属性值、权威结果、可用性或适用性变化 |
| relation membership / query predicate | 插入、删除、移动，角色/类型/属性导致进入或退出谓词；空查询也必须登记 |
| coverage / quality | 来源覆盖、时效、缺口、独立源可用性变化 |
| policy / semantic / personal profile | 适用批准版本或角色关系改变，不是所有 scope 全量无条件刷新 |
| host evidence / binding | 当前固定 scope、可信活动及归因变化 |
| authorization / guard | 优先阻断、取消、使当前 scope/投影及计算失效；不排普通任务 |
| clock threshold | 到达由领域给出的下次可能改变结果的时间，重新验证输入 |

依赖索引维护 forward (evaluationKey→dependencyKeys) 和 reverse (dependencyKey→evaluationKeys)，所有索引受 trusted scope 隔离，禁止让客户端看到跨授权的 dirty 数量。每个 evaluator 明确通过只读授权 reader 或显式 query descriptor 声明读取依赖，包含缺失属性、空集合、谓词边界、前后端点和相关质量/策略；不得依赖 JS Proxy 自动跟踪所有访问。关系移动 A→B 同时失效旧、新 membership；从状态依赖移除时清理 reverse。精确谓词匹配无法证明则登记较粗 scope/type/collection membership 键，保守重算已授权受影响范围。禁止只跟踪已返回实体；否则插入新阻塞项无法唤醒。图关系允许有环，有界 BFS/去重；计算依赖采用明确 DAG（relevance→signal/impact→attention→view），注册时检查环，运行中无进展/预算耗尽隔离该 evaluator，标不完整/unknown，绝不无限固定点执行。Kernel 不导入领域 evaluator；composition 注入可信实现。

```mermaid
flowchart LR
 E[Changed deployment DEP-7] --> K[status DEP-7 / membership old-new / quality]
 K --> I[Reverse dependency index]
 I --> A[REQ-050 impact evaluator]
 I --> B[Authorized test-target evaluator]
 N[REQ-060 unrelated] -.no matching dependency.-> I
 A --> P[New basis / evaluate]
 B --> P
 P --> R[CAS result and replace old dependency set]
```

#### Phase II-A 候选：最小影响定位契约

复用 §14 commit_change；可信变化摘要含 qualified changed keys/必要属性、旧新 membership/关系端点与 context、coverage/quality、cause、occurrence refs、内部 seq/commit/basis。非完整前后 payload，不另建日志或完整时态图。业务关系图可环路，计算阶段是有限明确方向；领域注册固定 ImpactRule（evaluatorId/rootType/触发类别/获准关系类型及方向/上下文/深度/预算/fallback），无任意 DSL、模型生成规则或 Proxy 自动追踪。复用 Data 的授权正反向关系索引，仅补充集合/coverage/policy/binding/clock 等必要计算依赖，空集合必须登记集合依赖。D = union(old impacted roots, new impacted roots, direct roots)，去重；多个关系同时移除时只查当前图不能恢复旧多跳根。旧路径定位必须有可信保留摘要、已有依赖或等价旧基准证据，无法证明完整则回退已获准 scope，不得把未知当空集合。预算耗尽也回退或标不完整/unknown，不泄露私有 dirty 数。仅使用授权图，不以隐藏节点作为业务计算桥；旧私有摘要用于可信失效定位而非对外展示。依赖捕获、注册与提交需 CAS，index 不一致重建，不能丢未完成义务。

```mermaid
flowchart TD
 J[Committed journal] --> K[Qualified changed keys and old/new membership]
 K --> I[Fixed domain impact rules]
 I --> C{Complete old and new impact proven}
 C -->|yes| O[Deduplicated affected authorized roots]
 C -->|no or budget exceeded| S[Authorized scope fallback]
 O --> E[Pure domain evaluation]
 S --> E
 E --> T[CAS current basis and fence]
```

反例：REQ-A→TASK→PR→DEP 同一批删除前两条边，当前图的 DEP 反向搜索无法发现 A，必须依旧路径依据或 scope fallback。任务 A→B 移动重算两端；空集合新增、删除、共享 PR/部署、多跳/环路、隐藏变化、覆盖和策略变化与同一授权 basis 全量 oracle 对照。

### 3. 接口、基准和执行批次

复用 §7 EvaluationBasis/Evaluator 概念，以下为私有接口示意，不冻结公共协议；具体类型沿 C08/§14/15，不重复定义可信 handle。

```ts
interface EvaluationBasis {
  readonly viewRevision: ViewRevision;
  readonly dependencyBasis: VerifiedInputBasis;
  readonly fence: VerifiedFence;
  readonly policyVersion: string;
  readonly profileVersion: string;
  readonly observationVersion: string;
  readonly dirtyGeneration: string;
  readonly evaluatedAt: number;
}
interface EvaluationResult<T> {
  readonly value: T;
  readonly dependencies: readonly DependencyKey[];
  readonly nextDueAt?: number;
}
interface Evaluator<I, O> {
  evaluate(input: Readonly<I>, basis: EvaluationBasis): EvaluationResult<O>;
}
interface ReactiveSchedulerPort {
  invalidate(change: VerifiedInvalidation): Promise<Result<void>>;
  recover(scope: VerifiedReadScope): Promise<Result<void>>;
}
```

VerifiedInvalidation 由可信 journal reader/Control/获准 domain version change 或 timer 生成，不能由外部 Adapter/Agent 自造。Evaluator 是纯函数：明确输入、固定 clock/basis，无任意 DB/网络/模型调用；输出 nextDueAt 是候选阈值而不是行动授权。实际应用层读取授权数据并提交；小计算按 batch 让出事件循环，重计算仅将 bounded immutable authorized input + basis 给可信 worker，返回复查、禁止 worker 写事实。Evaluator 业务异常标 evaluator failure/unknown，不静默以 false 清除风险；独立目标/分区继续运行。

启动/消费：
1. 启动先复核当前 control/guard/授权、store 与 consumer progress，取一致授权 baseline 与内部切点；无连续证据用 current/history-only。
2. 读取 retained journal 的有界区间；记录每个正式 occurrence（去重、按 PER 分类、实时资格由领域判断），另外生成可合并的 current-state dirty set；只在同一合法消费 scope 合并。
3. 依据 index 计算 dirty target，记录目标 generation 和待处理 cut；调度器 per scope/instance 有界公平队列、最大并发/时间/实体/字节预算，具体数值沿 §12 H3/H5 与 P2 实证。授权失效为独立高优先 gate，不依赖 scheduler；避免一来源占满内存/阻塞 DSH。
4. 从当前一致授权 view 捕获 basis；pure evaluation 可在事务外并行。提交时 CAS 所有影响输入版本、membership/predicate、policy/profile、observation、fence、dirty generation，允许证明相关基准未变时不必因无关内部提交废弃计算；无法证明则保守重新读取。旧计算不得清除新 dirty 或覆盖更新结果。
5. 在同一 owner transaction 保存适用 domain result/observation/episode/intent/due/receipt、依赖版本及相关 consumer progress；只推进到已处理或已持久登记可恢复义务的 journal 前缀（无缺口）。允许直接保留 cursor 后重读，优先简单路径；若分离 scan watermark 与 processed cursor，必须有持久 work obligations，不能因扫描完/入队/取消就认为已完成。正式 event eligibility 独立于 latest state 的重算；迟到恢复/失败事件不能被最终状态合并吞没，也不要求每个事件都通知。可证明的历史与不再满足实时资格的 event 只归历史。
6. 原子结果+依赖登记/版本或相同 transaction durable dirty obligation，防止 capture 与 dependency registration 之间发生插入而漏失；内存 reverse index 仅提交后按版本更新。索引尚未恢复/不一致时，scope invalidation fallback 并从合法 baseline 重建，不能清空可靠义务。先 subscribe/wake 再核对 durable head，或等价 read-register-recheck handshake，加上有界 reconcile，避免 lost wake；不能依赖单次 emit 保证可靠性。
7. 发布由 Context/PER 经当前 fence/actual sink 检查。UI/Agent 不读内部 revision/cursor；Agent 仅标记 dirty 在合法安全步骤或明确 query 消费，不能触发模型 loop。

```mermaid
stateDiagram-v2
 [*] --> BaselineRequired
 BaselineRequired --> Clean: verified authorized baseline
 Clean --> Dirty: matching change or due
 Dirty --> Scheduled: admitted under budget
 Scheduled --> Evaluating: capture consistent basis
 Evaluating --> Committing: pure result ready
 Committing --> Clean: matching CAS and durable obligations satisfied
 Committing --> Dirty: newer basis or conflict
 Evaluating --> Dirty: newer generation or recoverable cancellation
 Evaluating --> Degraded: evaluator error or budget exhausted
 Degraded --> Dirty: safe retry or changed input
 Clean --> BaselineRequired: gap / incompatible projection
 Dirty --> BaselineRequired: overflow / lost continuity
 Evaluating --> BaselineRequired: continuity unproven
 Clean --> Blocked: revoke or quarantine
 Dirty --> Blocked: revoke or quarantine
 Scheduled --> Blocked: revoke or quarantine
 Evaluating --> Blocked: revoke or quarantine
 Committing --> Blocked: invalidated fence
 Blocked --> BaselineRequired: fresh verified grant
```

状态为计算任务运行状态，不是 PER eligibility、业务正式状态、投递回执。Queue 满时合并 current-state dirty；若精确键集合超过预算，则为受影响已授权 scope 持久/可恢复地标 full-resnapshot-needed，保留 journal cursor/正式事件义务或按既定缺口规则降为 history-only，不能静默丢事件后宣称连续。慢 subscriber 以 C08 Snapshot recovery；关闭 UI 不影响已批准后台；关闭宿主停止 admission，取消/排空、持久 progress、恢复时再查 basis。Effect cancel 不是 durable progress。

#### Phase II-A 候选：可靠消费、版本及积压

首个纵向切片优先完成义务后推进 durable cursor；需要并行/合并时，可用同一 owner transaction 持久登记可恢复 dirty_work（evaluation key/generation/required cut/reason）与独立 event_obligation，再推进连续 scan watermark。逻辑记录可由现有领域表承接，非预设新表；没有可靠义务就不推进。扫描/入队/取消/内存 emit 都不是完成。current-state lane 合并最新目标，occurrence lane 保留每个正式事件消费义务，不意味着每个 journal row 都是 Event 或每个 Event 都提示。业务 occurrence、observation episode、receipt 身份分离。GC 必须依所有必需 consumer 的已完成或可证明独立持久移交水位、最早仍依赖 journal 的义务、重试窗口与保留政策，原子保存 truncation floor；短期 UI 落后重取 Snapshot，不阻塞永久回收。缺口按 C08/PER 走 history-only/合法基线，不补造实时事件。

```mermaid
flowchart TD
 J[Durable Journal] --> C[Consumer scan]
 C --> T[One transaction: obligations plus scan watermark]
 T --> D[Coalesced current state dirty targets]
 T --> O[Independent occurrence obligations]
 D --> E[Evaluate current authorized basis]
 O --> P[Perception eligibility and history]
 E --> W[CAS result and progress]
 P --> W
 W --> G[Current delivery gate]
```

DD01 materialVersion/resolutionBasisVersion（含负谓词及全部相关分区）与 dirtyGeneration 必须同时校验；新事实已提交但扫描尚未推进时也拒绝旧结果；旧投影命中读取和发送同样检查基准，不以缓存存在即 current。首代粗粒度版本即可，无关冲突实证后收窄。评估固定 clock，跨时效阈值须重新判断，旧 timer token 不删除新 due；休眠/恢复先验权限、连续性和实际时间，不补跑全部历史 ticks、不推断未知持续时长；统一最早到期唤醒，领域给定阈值，非每对象 interval。撤权/guard 是独立高优先控制，不排普通队列；主动查询、到期感知、普通重评、维护之间有界公平；满队列先合并 dirty、限制并发，范围失效回退，保留 occurrence 义务，明确降级，禁止无界积压。运行时原生 TS/Effect 的取消不是持久提交/外发撤销。

#### Runtime / Reactive / Perception 实际纵向集成（2026-12-09；Proposed）

基准 `5346257d1d37d7e62a5400887c09e3f453bae45a`；复核 GOV002/003、§12 已确认技术净收益原则、§14.6.3、DD03、DD06、PER003–006 与 CTX04 权威约束，延续同一可信 owner/原验收。推荐首个生产实现采用 SQLite 授权索引查询、明确影响定位、对象级纯 TS 重算、Effect 4 scoped worker/wake/timer；**不默认安装 TanStack DB、Effect PersistedQueue 或其他消息/流中间件**。TanStack [Live Queries](https://tanstack.com/db/latest/docs/guides/live-queries) 是有真实差分计算能力的集合机制，[官方项目页](https://tanstack.com/db/latest) 仍标 RC，不为 WorkNerve 业务事件/权限/事务提供直接权威；[Effect Queue](https://effect.website/docs/v4/concurrency/queue) 可复用有界内存调度，[PersistedQueue](https://effect.website/docs/v4/api/effect/persistence/PersistedQueue) 有自己的完成/重试语义，但不能未经整合就替代本项目同事务的业务义务/receipt/progress。首版保留一条事实 journal，不为每条变更再写一个框架级 durable queue。若后续证明需要高并发消费，按既有上段可靠义务模型演进，不提前建设。此为技术候选细化，不重开 PER/CTX 已确认设计，也不授权实现。

**A. 初始简单执行方式与升级边界。** 每个可信 consumer scope/evaluator lane 一个逻辑已完成 prefix，按小批读取 journal；有限共享 Effect worker pool 运行各 scope 的任务，不为每个对象创建常驻 fiber。每个 scope 的当前状态可以合并为同一根对象一次求值，但必须逐个处理该批的正式 occurrence 义务。首个纵向切片在该批全部适用结果/事件义务完成后，才在可信短事务内推进连续 cursor（同一事务写 owner-specific observation/episode/intent/dependencies/due/receipt/progress；依赖记录或可恢复依据不能漏）；不要求另外持久化 scan watermark 或逐任务 queue。对过大的批次缩小边界，不用一个超长数据库事务跨所有 evaluator。按独立合法消费者公平调度；无法完成的义务不通过其他已完成的 scope 跳过自身 prefix。长期失败按原规则隔离/可证明的持久义务或显式历史-only 连续性重建，不能悄然推进 cursor；保留边界/诊断和 GC 规则沿原 §16.3，不将失败伪成功。实测表明整批重试/头阻塞或公平调度无法满足预算时，才引入持久 dirty_work/event_obligation 与分离 scan watermark；不是两套默认生产实现。Effect 的内存 wake 可以合并/丢弃，因为恢复依据为持久 journal 与 progress；实际接收端仍做 register→read head→recheck 与有界 reconcile，队列不持久不等于业务变化可丢。

```mermaid
flowchart TD
 S[Verified source change] --> C[Trusted short commit]
 C --> J[(Durable journal and basis invalidation)]
 J --> K[Bounded consumer prefix / wake]
 K --> A[Old and new roots / authorized dependency lookup]
 A --> V[Capture immutable authorized basis]
 V --> P[Pure TS current-state evaluator]
 V --> O[Each formal occurrence obligation]
 P --> T[Revalidate complete basis / fence / generation]
 O --> T
 T -->|valid| D[Atomic owner result and progress]
 T -->|stale| K
 T -->|revoked| B[Block / no old delivery]
 D --> E[Current authorized view and due]
 E --> G[Actual delivery gate]
```

**B. 工程落点与调用边界（文件名示意；不新建 package 或竞争接口）。** 沿原 §16.5 目录，change-coordinator 按 current verified scope 读取可信 journal、消费者 prefix 及 change summary，impact resolver 使用 Data 已有旧/新关系摘要、正反向索引、固定 ImpactRule 与缺失/集合依赖定位根；dependency-index 最初不复制完整业务关系图。evaluation-scheduler 按受限预算调用 composition 注入的 evaluator，Effect 管 scoped worker、wake、取消及最早 due/reconcile；recovery 负责 cursor、gap、授权 baseline、过期义务，不拥有领域规则。Context 通过获准 reader 产生不可变输入/完整 basis，不 import Perception；Perception 四组 owner（Profile/Evaluation/Observation/Delivery）复用原 pure evaluator、commitObservation/相关窄命令、receipt/delivery intent；composition 负责 DAG 装配。伪代码仅展示流程，不另定义跨域 ABI：

```ts
// 固定可信消费者 scope，内部 change reader，不是公开 delta。
const batch = await readBoundedPrefix(scope);
const roots = resolveAffectedRoots(batch, approvedRules);
// 受信旧/新摘要或保守获准范围；不可只读当前边。
const input = await captureAuthorizedBasis(scope, roots);
const current = evaluateCurrentRoots(input);
const events = evaluateOccurrenceObligations(batch, input);
// 上述为领域 application 的私有调用，实际 evaluator 不接 DB、网络或模型。
// occurrence 需自身事件时序、证据及资格；不能只从 input 当前状态反推历史。
return commitOwnedBatchIfCurrent({
  basis: input.basis, prefix: batch.cut, current, events
});
```

commitOwnedBatchIfCurrent 是内部伪代码的流程名，不新增通用事务接口。实际实现由 DD01 可信 owner 的静态命令承接；多个 owner/过大批次用各自合法 prefix 与静态原子组，不要求把所有结果放在一个任意跨领域事务。允许 current-state 重算与 occurrence 处理采用不同业务输入及状态；只有在全部适用义务有可恢复完成证据时推进该消费者 prefix。CAS 必须同时复查 material/resolution/负谓词及 policy/profile/observation/fence/dirty generation 与 due 适用性，不以 dirty generation 单独证明基准；当前事实已变而扫描尚未来得及标 dirty 时仍拒绝过期结果。只在事务提交后唤醒发布，不重复调用自己写出的结果形成无界回路。旧投影如授权仍成立且无 guard 可按 CTX 明确 stale/derived-pending，不能冒称 current；失效授权时不展示旧数据。外部 sink 单独 H2，取消不等于回滚/外发撤销。

**C. 贯穿现有 REQ-050 例，保持 PER 已确认语义。** 以 500 个需求的合成 fixture 中 DEP-7 只关联 REQ-050 为例；10:00 可信部署失败只触发相关根，按用户批准的角色策略计算而非通用 30 分钟：发起人符合即时提示条件时生成候选 intent；测试人员若确实依赖环境、30 分钟容忍获准且连续性可证，则设置 nextDueAt 10:30；负责人按真实节点/必要门槛与替代条件。10:10 新尝试失败为独立可证 occurrence，不重置同一持续异常 episode；10:20 恢复取消过期未发意图及 due，10:30 不因旧 token 提醒；若直到 10:30 仍有可证持续异常则重评关注资格，不由 timer 伪造企业事件或自动判定阻塞。若关系移动 REQ-050→REQ-060，定位旧与新根并重算，空集合/隐藏子图需按授权和质量规则判断，不以缺失必然为无风险。若一次消费内失败→恢复最终状态与初始相同，保留每个可合法消费 occurrence，当前状态可只计算一次；没有连续实时证据、已过时或不满足当前规则时仅保留合法历史，不承诺每个事件都通知。seen/提示状态独立于真实业务风险；终态按原 PER 立即归档，最后一次感知例外仍经当前授权及原条件。撤权或 guard 阻断先于普通调度，无权结果/计数/旧通知不得交付。

**D. 净收益与退出。** 首代使用 SQLite 现有正反向索引 + 范围保守失效，不默认自建差分集合引擎、通用状态机、持久队列或每对象 timer。性能证据复用 H3/H5/DP04 和原 P2/FR：同 fixture 对比独立全量求值与对象级，记录实际被评估根数、查询计划、per-scope backlog/延迟、P95/P99、CPU/RSS、长任务、实际授权/事件恢复及维护复杂度；先排除无界查询/粗失效/重复采集等结构性问题。只在纯集合重算确为瓶颈且减少资源或代码维护成本足以抵消额外依赖、复制/订阅/版本一致性负担时，评估 TanStack DB 稳定版本的只读授权投影；无明显净收益则跳过，不使其成为 M1/M2 前置。Effect stable core 仍承接生命周期与调度，原生对照按已有 H3；不再逐框架开新理论专项。

本轮另做本地 Python SQLite 3.46.1 临时合成库实际检查（500 req、1 dep、change_log、progress、obs、occurrence、basis；无 Effect/Node、无真实权限、无性能测量，非生产 schema/独立 oracle）：初始 dep root1 ok，写 seq1 failed/seq2 ok，在更新 obs/occurrence 后、progress 前抛异常回滚，结果 (obs count, occurrence count, cut)=(0,0,0)；重试影响根 [1]、当前 failed=0 且两个 occurrence ID 均保留；关闭重开同 prefix 不重复消费，cut=2/count=2；seq3 root1 failed、seq4 移至 root2，旧新根 [1,2]，结果 [(1,0),(2,1)]；捕获 material/dirty/epoch 后先写新 material、dirty 未更新的 CAS 拒绝；捕获后增加 epoch 的 CAS 拒绝。8/8 手工明确断言通过（含受影响根固定预期比较，未对全部500需求独立求值、无真实 crash/并发/权限证明）；临时库已清理，未归档独立脚本，不把此处当可复现正式验收报告或性能跑分。原 RK-R01–04、H2–5/DP01–04、XCON、FR/P2/EP 保持；完整实际 evaluator、真实 Effect、Node26/Windows/DSH、可靠性/性能、独立接手及用户最终设计确认仍开放。未改代码/依赖/任务/协议/发布标准。下一步回归 J06 已有主线的 Host Bridge / Context / Presentation 组合交付接缝，按真实宿主 gate 与 P2 而非扩展更多技术候选收敛。

<a id="nextgen-observe"></a>

#### NextGen 工作区订阅的提交、失效与重连

[DD-01](#dd-01) 决定已提交的事实，[DD-02](#dd-02) 决定此刻谁可读取。当前本机试用通过 [observe](../../../packages/worknerve/src/composition/nextgen.ts) 订阅当前工作区，先注册监听，再发获准基线。显式历史版本只能查询。重连时从当前完整快照恢复视图，不能由此推定断开期间每个事件均已投递。

```mermaid
sequenceDiagram
    participant C as 采集调用
    participant S as SQLite 事务
    participant V as 授权视图
    participant U as 订阅者
    C->>S: 复核授权、前版并写入观察
    alt 写入历史快照前发生错误
        S->>S: 回滚
        S-->>C: unavailable
        Note over V,U: 没有本次失效通知或快照
    else 提交成功
        S->>S: COMMIT
        S->>V: 通知已提交版本
        V->>U: invalidate
        alt 回调内立即撤权
            U->>V: 撤销当前主体授权
            V-->>U: closed revoked
            Note over C,V: 本次调用可返回 unavailable，提交仍有效
        else 授权仍有效
            V->>S: 重读当前快照并复核
            V-->>U: snapshot 与版本依据
        end
    end
```

[客户端](../../../packages/dsh-plugin/src/client/workspace/viewClient.ts)把失效版本作为后续快照的最低版本，不能拿通知局部改写旧数据。接收快照要核对当前工作区选择器、版本、摘要及来源修订。跨日 `outlook` 只更新同一依据上的日期投影，不能替代新快照。依据冲突时关闭出错的读取路径；同一依据上日期未推进，或旧依据仍落后于待收版本时，不采用该派生更新。回执不明时先按当前授权对账，不据 `unavailable` 自动重复推进来源。

**可独立复验的交错顺序。** 在一次性 SQLite 库用 R-101 验证样本 1 和星港、青禾任务样本 1 建立 v1，保持需求修订为 1。全程记录订阅顺序，另查持久化结果。星港返回可控等待，青禾允许独立刷新。

| 步骤 | 操作 | 独立判据 |
| --- | --- | --- |
| 事务内失败 | 仅在临时库为 `nextgen_snapshot_version` 插入前设置中止触发器，刷新青禾到样本 2，随后移除触发器 | 返回 `unavailable`，当前快照及命令回执、历史快照、任务读取和未读行数不变。订阅仍只有 v1 基线 |
| 并发与重连 | 双源刷新等星港时，单独提交青禾第 14 版形成 v2。取消订阅，再断开青禾形成 v3，同修订恢复形成 v4，重新订阅 | 旧流依次收到 v1、失效 v2、快照 v2、取消关闭。新流首帧为 v4，无需先收到 v3 |
| 迟到与重放 | 释放旧双源读取，让星港返回断连。再单独重复读取青禾第 14 版 | 前者为 `stale`，不得以相同修订覆盖中间断连与恢复。后者为重放。快照保持 v4，两次均不产生新帧 |
| 读中撤权 | 再次挂起双源读取，撤权后立即重授，再释放旧读取 | 旧调用不可用，旧视图拒绝查询，原订阅因撤权关闭，仍为 v4 |
| 提交后撤权 | 新视图订阅，青禾第 15 版提交为 v5，在失效回调中立即撤权 | 调用返回 `unavailable`。该流只有 v4、失效 v5、撤权关闭。重启仍无权限，显式重授并新建视图首帧为 v5。重复读取命中原回执，不产生 v6 |

另跑[客户端帧测试](../../../tests/integration/nextgen-client.test.mjs)核对迟到、冲突及断线恢复。上述试验覆盖单进程工作区、受控交错和协议帧。不能据此关闭通用求值器的旧计算提交、持久消费进度、崩溃恢复及真实宿主传输验证。

### 4. 时间驱动、持久化和反例

复用 §14 的 due_work、consumer_progress、perception_state、attention_receipt；依赖索引、dirty set/队列默认可重建，若选择持久化 index 只作加速并标 basis/formatVersion。due_work key 为 (trusted consumer scope, evaluation key) + 当前 token/version，含 nextDueAt/触发理由/计算基准；同一目标更新替代旧 timer，不新造观察 episode。一个有界优先队列/最早阈值唤醒器，应用 Effect Clock/Schedule 或等价基础设施；非每对象 setInterval，按真实 clock 重新评估。阈值到达只表示需要重评；若 nextDueAt<=now 且无进展，不允许零间隔无限调度，按有界重试/等待新输入及诊断处理。绝对日历/业务时间使用已知精度和政策，进程单调时钟仅用于 elapsed scheduling/budget；系统时钟跳跃、休眠/重启触发重验，未知间隔不累计可证持续时间。未证连续性不能按原发生时间重新实时提醒。实际下一次重评时间由 PER 规则给出，不固定全体 30min 或从失败时刻盲算。

贯穿 REQ-050：10:00 DEP-7 失败，发起人已确认 immediate 策略→候选提醒；测试人员有已批准 30min 容忍且确实需要该环境，记录 nextDueAt 10:30；整体负责人按真实节点冲突/需要时间。10:10 新 attempt 失败是独立 occurrence，但同一必要目标持续异常不重置 episode。分支 A 10:20 证实目标恢复→重新评估 ended，取消旧 due 和过时未发意图；分支 B 10:30 仍获准且证实持续异常→测试关注 eligible，不产生新企业 Event，实际阻塞须门槛证据；分支 C 10:15 已知撤权→优先 gate 阻断，旧 timer/worker/receipt 交付不得复活；重获准恢复基线不重播旧 live。若目标门槛 10:05 已确定不可继续或已有可用替代，时间策略分别提前/取消；时钟不自动决定业务风险。相同事件在多个 UI 出现共享 PER observation，已读不解除持续风险。

```mermaid
sequenceDiagram
 participant D as Durable journal / timer
 participant K as Reactive Kernel
 participant C as Authorized Context
 participant P as Domain evaluator
 participant T as Transaction owner
 participant U as Authorized delivery
 D->>K: Committed changes or due token
 K->>C: Capture current authorized basis
 C-->>K: Facts / relations / quality / versions
 K->>P: Immutable input + fixed clock
 P-->>K: Value + dependencies + nextDueAt
 K->>T: CAS basis / generation / fence + owned updates
 alt current and authorized
 T-->>K: Durable result / progress / intent / due
 K->>U: Publish via current delivery gate
 else stale or revoked
 T-->>K: Reject stale update
 K->>K: Merge latest dirty or block
 end
```

### 5. 文件组织、验收和后续边界

```text
packages/worknerve/src/
  kernels/reactive/
    domain/
      evaluation-key.ts
      dependency-key.ts
      invalidation.ts
      basis.ts
    application/
      change-coordinator.ts
      dependency-index.ts
      evaluation-scheduler.ts
      due-queue.ts
      recovery.ts
    ports/
      evaluator.ts
      change-reader.ts
      progress-store.ts
      clock.ts
  runtime/                     # Effect scoped queues / timers / worker primitives
  kernels/transaction/         # atomic owned result / progress / fence coordination
  domains/context/             # authorized view + ContextChangeIndex / consumption
  domains/perception/          # relevance, signal, temporal impact, attention, intent
  infrastructure/persistence/  # durable journal / progress / due implementations
```

文件名示意；pure domain 不依赖 Effect/DSH/IO；Kernel 不 import Context/Perception implementation；业务 evaluators/ports 由 composition 注入，事务协调不夺取各域所有权。DD-04/06 补实际 Context/Perception evaluator 和投递接口；不另建 reactive DB、第二总线或重复领域状态。Context Change Index 消费 scope 与 PER 个人策略分离，不以通知静音决定任务上下文。

独立验收沿 C08/PER/CTX/FR/P2：incremental vs full evaluation 在同授权 basis、相同时间、相同业务证据下等价（empty→insert、delete、move、quality/role/policy、graph cycles）；A→B→A 多 occurrence 不被 latest-state coalescing 吞掉；故障注入 cursor/intent/receipt/dep-index 的事务前后、lost wake、消费 gap、队列满、旧 basis/new dirty CAS、撤权/guard 并发、时钟跳跃/恢复/不确定、通知 outcome unknown、关闭 UI 与重启、多个来源公平及 P2/§10 合成规模，真实 DSH 生成同时测队列/CPU/RSS/事件循环。Effect A/B 和 TanStack IVM 对照仍沿 §12 H1–H5，未经证据不引入具体版本或额外框架。

#### 联合接口审查与证据边界（候选）

DD01/02/03 共用当前 VerifiedReadScope、可信 VerifiedInputBasis、C08 Result/Failure、TrustedTransactionPort，§14 后期命令契约优先于早期 TrustedCommitPort 示意；scope 是运行时能力而非可持久业务身份，p/v/o、Event、evaluation key、attempt/receipt、internalSeq、public revision、source checkpoint、dirty generation 独立。业务事实/receipt/checkpoint/journal/必要投影失效原子；领域 observation/episode/receipt/progress/due/必要可恢复义务原子，不能让 Reactive 写企业事实。影响定位与评估在事务外，可信短事务验证全部基准；网络、模型、外发不在 DB 事务内。权限 owner 与 writer/gate 协同，已知失效独立优先、durable ACK、恢复前闭门；外部发送不声称 exactly-once。原 §14 AuthorizedFactReader/AuthorizedChangeReader 面向合法读/公开 delta，内部 JournalReader 不等于公开订阅；可消费 journal 的变化摘要仅可信内核，UI/SDK/Agent 不直接读取。依赖 DAG 与运行协作/反馈区分；Reactive 不 import 具体 Context/PER 实现，composition 注入 evaluator，Runtime 统一资源 owner。

```mermaid
sequenceDiagram
 participant A as Authorization
 participant D as Data and Transaction owner
 participant R as Reactive
 participant E as Domain evaluator
 participant G as Delivery gate
 A->>D: Verified scope and current fences
 D->>D: Fact checkpoint receipt journal and invalidation commit
 D-->>R: Wake plus durable head
 R->>E: Authorized immutable basis
 E-->>D: Owned observation or projection update
 alt Current material generation and fence
 D-->>R: Durable result and progress
 R->>G: Prepared authorized delivery
 G->>G: Actual sink and current admission
 else New material or revoked
 D-->>R: Reject stale or block
 end
```

本轮联合审查实际运行 Python 3.13.5 / SQLite 3.46.1 临时库，WAL/synchronous=FULL，独立子进程在同事务写 dirty、三条 occurrence obligation、cursor 前/后 os._exit(13)：重开 DB (cursor,dirty,obligation) 分别 (0,0,0)/(3,1,3)，重复后仍 (3,1,3)。控制材料版本 1→2 而 generation 未变，旧 CAS 拒绝；旧 generation、旧 epoch 拒绝，当前组合接受。另以合成前后边集合正向遍历确认多跳删除使原根不再可达（非生产 old-path resolver）。§15 同次精确元组测试见其证据。临时探针未归档独立脚本，非完整 WorkNerve、DSH、生产 DDL/驱动、真实并发/休眠/安全/性能。前序 A–D 报告的 104/250 批次、计算次数/百分比、Node 断言总数及旧 JS 10/10 等缺少可独立核对执行资产，保留为历史报告，不计为已复核结果。Effect/TanStack DB 固定源码证据沿 §7/12，未安装或实测 A/B；真实 Runtime 选型未冻结。

风险与退出：RK-R01 旧/新多跳定位（Design Gap，DD01/03/04/06，旧摘要或获准 scope 回退及独立全量 oracle）；RK-R02 持久消费/恢复（DP-03 Probe Required，故障注入 progress/obligation/receipt/GC）；RK-R03 跨域 basis/授权与最终交付（DP-01/02 Architecture Risk，DD01/02/04/06/07/10）；RK-R04 原生/Effect A/B、真实 DSH 并发/性能（DP-04 与 H3/H5 Probe Required）。验收固定 C08/PER/CTX/FR-08/09/11/P2，空集合/多跳删除/移动/环/覆盖/权限、隐藏世界、A→B→A、lost wake、gap、崩溃前后、旧 material 未扫描/dirty CAS、休眠/时钟、队列积压/公平、通知未知、不自激，记录固定输入、独立 oracle、命令、版本、实际及失败/跳过。TD01/05 静态具备，TD02–04/06–08 Open；整体软件 DD10–12 归档与并行专项联合核查仍待完成，本节不擅自替代其资产。无新任务、新依赖、协议改动或工程授权。


