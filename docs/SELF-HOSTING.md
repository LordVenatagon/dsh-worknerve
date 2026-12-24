# Self-hosting / 项目自举与真实研发流程

This guide defines the operating rules for the private **DSH Workbench Development** Project. Its existing title remains the provisioning lookup key. [Issue #3](https://github.com/LordVenatagon/dsh-worknerve/issues/3) records the actual Project URL, verification evidence, capability limits, review and acceptance.

## 1. Authority / 权威边界

- DSH WorkNerve uses its own GitHub development activity as a Living Reference Environment. GitHub supplies repository-specific facts. The project protocol defines the Canonical Business Model uniformly across sources, including identities, relations, times, evidence and unknowns.
- SIM-01–SIM-08 cover controlled synthetic business scenarios, reproducible faults and recovery. GitHub captures real development and collaboration over time. Separately authorized enterprise environments verify heterogeneous platforms, enterprise permissions and authoritative semantics for real integration acceptance.
- Adapters operate independently of the UI and enable verified perception capabilities incrementally under the current channel's grants. Keep unavailable capabilities, data and history unknown. Future authorized operations require explicit grants, approvals and audit. Atlas 4.5.6 remains the immutable product-intent and experience reference; current equivalent-or-stronger acceptance follows the [roadmap](PRODUCT-ROADMAP.md) and [FR/P2](FIRST-RELEASE-GATES.md), without reducing original coverage.
- [CODEX-TASK-01](CODEX-TASK-01.md) remains the historical authoritative specification for accepted #4, not an active implementation instruction. Current authorization follows AGENTS.md, GitHub Issues and explicit approval; J06 is the formal engineering preparation entry. ChatGPT defines and archives requirements, architecture and task boundaries, then reviews engineering evidence independently. Codex implements, tests and reports within the approved scope. The user decides major scope changes, stage/product acceptance and releases. For main, verify the current [DEV-MAIN-1 delegation and exclusions](DEVELOPMENT-GOVERNANCE.md#dev-main) or an explicit maintainer decision. Ordinary task acceptance, issue closure and designated integration merges may be delegated under GOV-001 §3.1. GitHub is shared evidence; each task has its own implementation and independent verification context, with session references when available.
- Keep this Project private, restrict it to the named repository, and keep credentials and enterprise data out of its code, logs and comments. Real enterprise integrations remain separately authorized.

## 2. Setup / 初始化

Use the authenticated owner account and Python 3.10+. If GitHub CLI is available, check its credentials and user-level access. Refresh scopes only when GitHub reports missing authorization. [GitHub CLI project commands](https://cli.github.com/manual/gh_project)

```sh
gh auth status
gh project list --owner @me
# Run only when GitHub reports missing Projects OAuth scope.
gh auth refresh -h github.com -s project
```

Historical bootstrap only: the old script assumes a private repository and obsolete Project options. The repository is public; the existing Project remains private. Do not apply the old script to the live Project. Use the existing Project UI or separately scoped native tooling. The script uses GitHub CLI credentials when available, an existing Git Credential Manager credential, or `GH_TOKEN` injected directly by an approved local credential store. Project operations require the repository grant and the necessary Projects grant. Keep credential values out of commands, configuration, logs and chat.

```sh
python -B scripts/bootstrap_project.py
python -B scripts/bootstrap_project.py --inspect
python -B scripts/bootstrap_project.py --apply
```

Use a single writer. The setup verifies the owner, private repository, private open Project and seed Issues, links the repository, creates missing fields or items, preserves populated values and verifies native relationships. Use `--project-number N` to reuse an already verified match explicitly. If several Projects share the title, resolve the ambiguity with the owner. After partial failure, inspect live state, resolve the specific error and rerun against the same Project. Keep unconfirmed dates, responsibilities and health unknown. For #3 and #4, provide `--actual-start YYYY-MM-DD` only when the confirmed date matches the recorded start evidence. For native Issue relationships independent of Project permission, use `--inspect --relations-only` and `--apply --relations-only`.

### Fields and native relationships

| Field | Type and options |
| --- | --- |
| Business Type | Single select: Requirement, Tracking, Task, Defect, Research |
| Stage | Single select: Intake, Analysis, Design, Review, Planning, Development, Verification, Delivery, Acceptance |
| Execution | Single select: Proposed, Ready, In Progress, Blocked, Review Ready, Accepted, Superseded |
| Health | Single select: Normal, At Risk, Blocked, Unknown |
| Priority | Single select: P0, P1, P2, P3 |
| Module | Single select: F01/F02 foundations; K01–K04 kernels; B01–B05 business; X01–X03 experience/host; V01/V02 verification/governance. Legacy options are retained for history. |
| Executor | Single select: Human, ChatGPT, Codex, DSH, Multiple |
| Planned Start / Planned End | Two date fields for confirmed planned bounds |
| Actual Start / Actual End | Two date fields for evidenced actual bounds. Record the underlying event's timestamp and timezone in its activity. |

Use GitHub's native assignees, milestones, sub-issues and dependencies. `Executor` describes the work role and grants no privileges. Current relationships include #2 → #37 and the verified defect links [#149](https://github.com/LordVenatagon/dsh-worknerve/issues/149) and [#150](https://github.com/LordVenatagon/dsh-worknerve/issues/150) under #2. Keep #2 → #4 as a historical relationship even while GitHub retains the native edge. The original links #1 → #3 and #5 are historical, with #5 blocked by #3 and #4. Before correcting a difference, confirm the latest business decision and record the reason on the affected Issue. [Sub-issues API](https://docs.github.com/en/rest/issues/sub-issues) · [Dependencies API](https://docs.github.com/en/rest/issues/issue-dependencies)

### Native views

Open the Project link from #3 and check that it is Private. Reuse views created by provisioning. For each missing or incomplete view, select **New view** or the existing tab, then **View** → **Layout**. Configure its fields and filter, then select **Save** by the filter or **View** → **Save view**, then confirm the prompt. Choose custom field names via filter autocomplete. Commas separate alternative values of one field. Inspect completed work by temporarily clearing the active-work filter without saving. [Managing views](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/managing-your-views) · [Filtering Projects](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/filtering-projects)

| View | Layout and filter | Configuration |
| --- | --- | --- |
| Modules | Table. `is:open business-type:Task,Defect,Research` | Group by Module; slice by Milestone, sort by Priority. |
| Requirements | Table. `is:open business-type:Requirement,Tracking` | Group by Parent Issue. |
| Execution | Board. `is:open business-type:Task,Defect` | Set **Column by** to Execution. Show Stage, Health, Priority, Executor and Assignees on cards. |
| Roadmap | Table of open work | Group by Milestone. No invented dates. |
| Agent Queue | Table. `is:open business-type:Task,Defect executor:ChatGPT,Codex,DSH,Multiple execution:Ready` | Show Executor, Stage, Execution, Health and Priority. The queue gives visibility. Work inherits the verified stage or task authorization; no duplicate approval for in-scope actions. |
| Acceptance | Table. `execution:"Review Ready",Accepted` | Group by Execution. Show Stage, Actual End and linked PRs where available. The Issue holds evidence and the final decision. |
| Attention | Table. `label:attention -execution:Accepted,Superseded` | Show Health, Execution, Stage, Priority and Assignees. Mark an actual risk, pending decision or blocker with the repo's `attention` label and an evidence comment. |

The Attention label provides one shared filter because GitHub Projects supports OR within a field. Keep Health and Execution independent. Clear the label when the actual attention condition resolves. Keep native Status distinct from the custom Execution lifecycle. Use the Acceptance view, a temporary `execution:Accepted,Superseded` filter, or supported API queries to find historical work. [Board column settings](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/customizing-the-board-layout) · [Roadmap date settings](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/customizing-the-roadmap-layout)

### Native workflows and audit

1. Open the Project's top-right menu → **Workflows** → **Default workflows**. Open **Auto-add to project**, select **Edit**, choose only `LordVenatagon/dsh-worknerve`, enter `is:issue`, then **Save and turn on workflow**. Provision existing Issues explicitly. Verify the next genuine new Issue enters the Project. [Auto-add configuration](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/adding-items-automatically)
2. Use **Item added to project** → **Status: Todo** if a technical intake default is needed. The task template declares **Proposed**. During triage set empty custom Execution to **Proposed** and record who classified it. The coordinator records Ready after verifying current task or stage authorization, dependencies, ownership and scope. Create new Issues from the repository templates or an unfiltered view. Adding from a filtered view can populate fields implicitly. [Built-in workflows](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-built-in-automations) · [Filter behavior](https://docs.github.com/en/issues/planning-and-tracking-with-projects/customizing-views-in-your-project/filtering-projects)
3. Turn off **Item closed**, **Pull request merged**, **Auto-close issue**, and any rule that accepts, closes or archives work based on a merge or CI. In **Statuses** → **Sync with issue status**, verify that the toggle is off. Inspect **Pull request linked to issue** and **Item reopened** before enabling either. Keep automated archival disabled until the user approves an explicit acceptance-based rule. Disable **Auto-add sub-issues to project** so related items never import from another repository through this rule. [Workflow defaults and status sync](https://docs.github.com/en/issues/planning-and-tracking-with-projects/automating-your-project/using-the-built-in-automations)
4. Link delivery PRs and Issues both ways. Use `Refs #N` and omit auto-closing keywords from delivery PRs. Record Actions run URL, head SHA and result on the task. Reproducible local evidence may carry **CI Not Run**. For schedule changes record old and new dates, decision, reason and observed time on the affected Issue.
5. Reopen each view and workflow to confirm saved state. Read back exposed configuration via supported APIs. Record remaining settings, unobserved trigger behavior and unavailable history on #3. Configuration, capability discovery and observed execution each require their own evidence.

Keep custom automation in versioned scripts or GitHub Actions. CI should run tests and expose run evidence with only the repository permissions it needs. Projects mutations require a separately scoped authorized credential. Keep generic merge/CI-triggered automation out of acceptance and closure decisions. Explicitly delegated, independently verified ordinary task closure and designated stage integration may follow GOV-001 §3.1; generic automation cannot merge main or publish.

## 3. Business model / 业务结构

- Business Type, Stage, Execution and Health describe independent dimensions. A development-stage requirement can have failed CI, a blocked child or unknown health.
- Stage follows Intake → Analysis → Design → Review → Planning → Development → Verification → Delivery → Acceptance. Record the reason and evidence for rework, redesign or retest. Execution follows Proposed → Ready → In Progress → Review Ready → Accepted, with explicit Blocked and resumption transitions. The user confirms stage/product acceptance and major supersession; delegated ordinary task acceptance follows GOV-001 §3.1. Record a replacement or reason for Superseded.
- Planned and actual bounds come from approved plans and observed work. A missing value or missing history is Unknown. Track Agent execution, code commit, PR merge, CI conclusion, task acceptance and requirement completion as distinct activities or decisions.

## 4. Operating loop / 执行闭环

<a id="review-signals"></a>

**定时复查。** 已有可靠检查点可先运行 `pnpm project:review --brief`。一次 GitHub GraphQL 查询返回 main SHA、开放事项和 PR 的编号与更新时间、PR 的目标分支、baseSha、head 和草稿状态。与上次检查点比对新增、消失、变化项。输出 `signals_only` 仅帮助定位。未覆盖已关闭事项的变更、授权与停止、并行文件、CI、讨论及未投递的通知。另查有效决定和未完条件，不能据摘要推断无工作、独占或准入。任一列表超过 100 项、读取失败或缺页时退出非零，回到完整交接并核对遗漏。

**当班交接。** 先看[项目运行规则](DEVELOPMENT-GOVERNANCE.md#项目如何持续运转)。在仓库根目录运行 `pnpm project:review`（Node 26、pnpm 12.27、可读取本仓库的 GitHub CLI）。默认紧凑 JSON，人工展开可加 `--pretty`。逐 PR 读取文件及重命名前路径，前后各合并查询一次主线、开放事项、负责人和 PR 基准及提交。超出单页容量或 GraphQL 调用失败时用完整分页 REST 读取，缺失证据不能放行。

新接手、认领及写入前完成全查。一次连续实施中，同一负责人、attempt、基准和写入范围内，确认原结果仍有效时共用一次完整读回，逐文件编辑、分步测试和只读协作者无需各跑一遍。换手、恢复写入、基准或范围变化、并行写入可能相交、结果不完整或无法确认有效性时重新全查。写入、恢复、推送和合流仍须实时核对授权、停止、归属、依赖、实际分支、环境及本地修改，摘要不能代替全查。多人共改同一文件时由整合人协调。同一任务占用、不同目录影响同一契约、未推送的工作及暂停仍须查原始记录。

| 读回 | 如何处理 |
| --- | --- |
| `observed`（退出码 0） | 按 `next` 核实共享路径和基准。产品工作查完整业务路径缺口，再核实设计、依赖和负责人。即使没有开放事项，也回到父目标与独立证据。 |
| `partial` 或 `changed_during_read`（退出码 2） | 定位 `incomplete` 涉及的 PR 或重新读取已漂移的基准；已发现的交叠仍值得核实。 |
| 读取失败（退出码 1） | 记录证据不可用，核实现有 GitHub 读取通道。缺失信息不解释为零工作。 |

**核实完整业务。** `trace_business_flow_to_dsh` 提醒协调者沿[首个产品场景](PRODUCT-ROADMAP.md#dsh-first)核对来源、正式业务处理、持久化、授权及 DSH 消费。它替代原先从界面第一个受阻操作选工作的提示。观察结果不授权进入宿主。维护和独立研究沿用原目标。`recheck_pr_base_against_main` 表示指向 main 的 PR 返回的 `baseSha` 与本次读取的主线 `commit` 不同。只复核本次要送审或合入的组合及对应检查，不因无关旧 PR 触发同步或阻塞当前工作。相同也不能证明分支包含主线或 CI 已通过，仍需在合流前核实。

**查设计原文。** 产品任务涉及 `trace_design_to_tasks_and_consumers` 时按[设计拆分与核对](DEVELOPMENT-GOVERNANCE.md#按设计拆分与核对)执行。首个场景可直接运行完整读回中的 `firstScenario` 命令（`pnpm project:trace <main完整SHA> R-101`）。本地需有该提交。按同一版本读取路线、J06、J03、工程用例、DD-09 正文、相关 P2 条目和 Atlas 原件。按[设计意图](DEVELOPMENT-GOVERNANCE.md#design-intent)区分现行承诺与参考做法，核实原方案是否也有局限。引用原件时核对版本。缺失或重复时查回原文。此入口只定位资料，不判断实现合格，也不把完整 P2 提前到单项交付。

协调者和独立验证者可分别运行 `pnpm project:trace <设计提交完整SHA> XCON` 联读 J03 的 30 组输入预期与接口落点。日常只查相关项，如 `pnpm project:trace HEAD XCON-10 P05-03 P06-03`。HEAD 指本地已提交版本，核对输出 SHA 与已批准基准。回到上下文检查适用性、未编号条件和禁止行为，再核对任务。无需新增台账或让维护者逐条填写。

工具只读软件 DD、Adapter ED、T02 §3、PER、Business Context、首发门槛和产品路线的 Markdown 表格首列及部分编号标题。可按 ID 或同族前缀检索（如 `BC-A`、`PE-A`、`IE-A`、`SKL`）。T02 §2 仅用于枚举，须回 ED 或 §3 读取用例。核对 FR、EP 和 P2 时按原文和原编号区分同前缀的其他条目。返回 0 只代表检索成功，1 表示输入或 Git 读取失败，2 表示未找到指定项或 XCON 两表行数、列结构需核对。其他格式、未列明的族成员、不同层级的证据与语义必须回原文独立审查。检索结果不授予权限，不签发验收。见[项目实测与反例](reports/PROJECT-DESIGN-AUDIT.md)。

协调者在原事项记录有业务意义的变化。Issue 的指派与清单只提供检索线索，实际准入仍需可信授权、依赖及有效认领。上述命令不会认领、写入、派发或通知成员。独立验证可用 `pnpm test:governance` 在本地设计和合成输入上复跑规则回归。

1. On the parent requirement, the stage owner records the intended user, the capability they should gain, the supported environment and an observation that would disprove the claim. Link the approved design, scope, baseline and authority. Use the same record across sessions.
2. At each handoff, compare that claim with the current integrated result. Reuse the relevant task or choose an experiment when the missing piece is evidence. Check the current authorization, dependencies and active owner before writing. Keep one implementation attempt per task.
3. Record substantive checkpoints, tested commits, environments, actual outcomes and limitations in the original Issue/PR. Repair and retest routine failures there within the grant and budget.
4. The independent verifier derives expectations from the authoritative design, tries the supported entry from a clean environment and reconciles the results with the implementation report. Link the applicable positive and negative evidence. An ordinary delegated task can be accepted after its own gates pass.
5. The stage owner returns to the parent objective even when the queue is empty. For stage acceptance, report what the next user can rely on, failures and approved deferrals, and the decision requested. Only the maintainer can confirm stage exit. Main integration, release and downstream execution have their own decisions. Record a material contradiction to a prior conclusion once, identify affected dependents and continue independent authorized work. See [GOV-001](DEVELOPMENT-GOVERNANCE.md#31-阶段授权双循环与有界-pr-协作gov-001).
6. The [local read-only adapter](../packages/dsh-plugin/README.md#github-local) in [#5](https://github.com/LordVenatagon/dsh-worknerve/issues/5#issuecomment-7881530188) captures authorized fields, native relationships, PR/CI and supported observations. Preserve source IDs, evidence and unknowns. File a defect with raw evidence, intended semantics and an independently verified correction when needed.

### Concurrent collaboration / 并发协作

Use [Agent Engineering Guide §8.2.4](AGENT-ENGINEERING.md#824-多人多-agent-并发协作协议) as the sole execution protocol. Keep the Task ID, stage authorization revision, objective/dedup key, dependencies, accountable owner, actual executor/session, attempt, base SHA, task branch/workspace reference, write scope, consumed contract revision and evidence in the existing Issue/PR. Record claim, release, takeover, scope change and integration events as substantive activity; Project fields mirror business state, not exclusive ownership or authorization. Do not create a second issue database or treat assignees, labels or Project updates as atomic locks.

Until multi-node gates are demonstrated and authorized, use one trusted admission/claim coordinator and one implementation writer; members request assignments via that entry. Keep task-specific branches/worktrees and coordinate shared contract/root configuration writes with the designated owner/integrator. Reuse existing native dependencies and review/CI records; verify the actual combined target baseline before integration. A failed or stale attempt may not overwrite another attempt's work or clean its resources. Automatic multi-node claims, lease expiry takeover, CODEOWNERS enforcement or Merge Queue are not claimed enabled. Normal authorized coordination does not require fresh user approval; main merge, stage/product acceptance and broader grants remain governed by GOV-001.

### Standing authorization for acceptance sync / 验收状态同步默认授权

The repository owner approved this standing authorization on 2026-12-07 for [DSH Workbench Development, Project #1](https://github.com/users/LordVenatagon/projects/1) and its existing items from `LordVenatagon/dsh-worknerve`. After an Issue records the owner's explicit acceptance, Codex may set that item's custom `Execution` field to `Accepted` and read it back without asking again. Verify the repository, Project, stable work item ID and acceptance record first. [WB-TASK-004 / Issue #9](https://github.com/LordVenatagon/dsh-worknerve/issues/9) is the first verified example.

Use a currently authorized owner channel. The signed-in GitHub web session is a fallback when the available API or credential lacks Projects access. GitHub CLI's [`project` OAuth scope](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps#available-scopes) grants read and write access to user and organization Projects. The default operational authorization here is restricted to Project #1 and the single field above. This historical narrow standing grant is not a blanket permission. A newer verified stage authorization may cover ordinary Task acceptance, dependent task activation, Issue closure and designated stage integration under GOV-001 §3.1; credential/grant changes, main merging, publishing and access changes retain separate authorization requirements.

### Activity comment format

Reuse fields supplied by GitHub, the host and linked records. Add missing facts once when the state changes. The example lists fields to cover across these records. Use Unknown for unavailable session information.

```text
Task ID: WB-TASK-002 / #4
Actor: ChatGPT | Codex | Human | DSH
Activity Type: started | checkpoint | blocked | review-ready | review | acceptance | schedule-change | semantic-feedback
Observed At: ISO-8601 timestamp or Unknown
Session Reference: authorized stable ID/link or Unknown
Evidence Reference: commit / PR / CI / report URL or Unknown
Result: factual summary and actual test result
Next Action: responsible actor and next step
```

Record the actor and time of the observed event. GitHub separately records the comment author and creation time. For schedule changes add old date, new date, reason and affected item. Comments provide explicit operational evidence alongside whatever native history the channel supports.

## 5. Capability discovery

Record host, channel, identity, grant, operation, observed response and prerequisites. Distinguish platform gaps, channel gaps, missing grants, available but unverified operations, and operations verified by actual input and readback. Record historical coverage limits separately. Repository administration and user Project grants are checked independently. Schema discovery establishes operation availability, with successful live readback establishing execution for the tested scope. Capture these findings for #5 in the governance record.

### Current repository readback · 2026-12-20

The [maintainer's decision](https://github.com/LordVenatagon/dsh-worknerve/issues/5#issuecomment-7881530188) supersedes the December 10 deferral for this local read only. It uses the owner's existing GitHub CLI login on github.com. GraphQL checks the viewer, owner, public repository ID, User Project #1, native Issue and item join before reading the four date fields plus Status, Stage, Execution and Health. The private values remain in the isolated local workspace. They must not enter issue comments, chat, recordings, CI, repository fixtures or external providers. The product grants no GitHub write access.

The [dedicated local check](../tests/host/dsh-github.mjs) exercises the installed host and explicitly bound offline session. [Synthetic tests](../tests/integration/github-workspace.test.mjs) cover otherwise unobservable failures and corrections. An observed change compares two complete readings within the same grant. Neither a sub-issue edit nor a Project edit has to advance the parent Issue timestamp. Keep the latest observed facts independent of the historical coverage limit. Neither a reference nor a merge nor a successful workflow closes the linked Issue. Existing acceptance, other real systems and M4 remain separately gated.

## 6. Acceptance / 验证

- [ ] Private Project and repository association are readable. All 11 fields, imported Issues and native parent and dependency links match the approved state.
- [ ] Six views and workflow settings are saved and inspected. New item intake is verified on a real Issue when observed.
- [ ] Re-run bootstrap and verify counts and existing non-empty values. Check safe failure when authorization is insufficient.
- [ ] Verify that supported APIs return Project state and available activity evidence, and record partial history coverage.
- [ ] Use #3 as the first real governance lifecycle record. Link start, execution, delivery, independent review and the user's eventual acceptance decision to the actual Project, verified configuration, commits and PR.
- [ ] Use #4 for the real SIM-03 execution and evidence. Label controlled failures as synthetic. Reserve #5 for separately authorized reference Adapter testing.

Seed records: [#1](https://github.com/LordVenatagon/dsh-worknerve/issues/1), [#2](https://github.com/LordVenatagon/dsh-worknerve/issues/2), [#3](https://github.com/LordVenatagon/dsh-worknerve/issues/3), [#4](https://github.com/LordVenatagon/dsh-worknerve/issues/4), [#5](https://github.com/LordVenatagon/dsh-worknerve/issues/5).


## 7. GitHub delivery gates / 交付门禁

- The active [WorkNerve delivery ruleset](https://github.com/LordVenatagon/dsh-worknerve/rules/29199429) targets the default branch (`main`). It requires a PR, resolved review discussions, and a successful `windows` check from GitHub Actions against the current target baseline. The required manual approval count is **0**; approval by someone other than the last pusher is not required. Direct pushes, force pushes and branch deletion remain blocked. The ruleset does not enable auto-merge or authorize a new stage. Add stage branch targets only after explicit authorization.
- **2026-12-11 audit / #52:** actual active ruleset 29199429 has 0 approvals and only the Actions `windows` required check; the independent-review App is not a required check. The candidate's own workflow/tests can change, so this is not independent authorization or semantic completeness proof. Before enabling a new required check, exercise a protected-base/independently controlled reviewer, complete design/task/evidence context, exact revision and source binding, and isolated positive/negative cases per [GOV §7.1](DEVELOPMENT-GOVERNANCE.md#71-github-最小充分门禁g01g30). PR #44 owns the existing App candidate; #52 coordinates integration, not a duplicate reviewer. Never switch off the existing gate before verified migration.
- Independent engineering evidence remains part of the applicable task or stage acceptance, separate from the native PR merge gate. Stage acceptance stays with the maintainer. Main integration follows DEV-MAIN-1 where effective and otherwise requires an explicit decision. The Review Bot and an additional required review check are deferred; [PR #44](https://github.com/LordVenatagon/dsh-worknerve/pull/44) remains a draft. Do not treat an unset required check, CI, a merged PR or a closed Issue as independent review or acceptance.
- Require the GitHub Actions `windows` check from WorkNerve foundation on up-to-date candidate branches. The same job uses an allowlisted light whitespace check for ordinary documentation-only PRs, full Windows verification for other changes or uncertainty. A required job must not be skipped; path filtering at workflow entry can leave it permanently pending. Check source is not a signature over the workflow definition. Review workflow, critical tests and selection logic against the protected base, not PR self-attestation. See [required-check behavior](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks).
- Activate path-specific CODEOWNERS only after the maintainer has named eligible owners for workflow/governance, public contracts/security and the shared engineering baseline; verify owner-authored work can get a separate eligible review. Cover CODEOWNERS itself once added. No blanket module assignments; this is review routing, not file write isolation.
- Leave repository Auto-merge off; personal repositories cannot rely on an organization Merge Queue. [Agent Engineering §8.2.4](AGENT-ENGINEERING.md#824-多人多-agent-并发协作协议) governs separately delegated stage-only automation. Only the authorized coordinator may integrate a reviewed main PR under [DEV-MAIN-1](DEVELOPMENT-GOVERNANCE.md#dev-main) or a specific maintainer decision. Never infer business acceptance from CI, merge or closure.
- Verify with synthetic changes on an isolated protected base, recording actual head/base, reviewer eligibility and check URLs. Report outcomes that require unavailable identities as Not Run; administrator success is not a non-admin permission test. Stage and acceptance decisions stay separate; M2 is not opened by this change.

Sources: [GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets), [Kubernetes OWNERS](https://www.kubernetes.dev/docs/guide/owners/) for review ownership, [Prow Tide](https://docs.prow.k8s.io/docs/components/core/tide/) for current-base integration. [Rust Bors](https://rustc-dev-guide.rust-lang.org/tests/ci.html) separates approval from exact integration CI; [Linux patch routing](https://www.kernel.org/doc/html/latest/process/submitting-patches.html) routes only relevant changes to maintainers; [uv contributing](https://docs.astral.sh/uv/reference/contributing/) keeps ordinary contributions lightweight. Reuse role separation and serial verification, not a bot fleet.

## 7.1 Independent review check / 独立审查检查

**Candidate only (#44/#52); not deployed.** Existing ruleset 29199429 requires zero manual approvals, PR + resolved threads + Windows CI. It does not require this App. Keep existing protection. Deploy only after maintainer approval and isolated real positive/negative evidence; no change to main merge, task acceptance, stage exit or execution authorization.

Use a distinct private GitHub App scoped to this repository: Checks write, Pull requests read, Contents read, Issues read, Metadata read. No repository administration, Contents/Issues/PR write, Project or merge permissions. Host runner, trusted policy and private key must be inaccessible to candidate implementation sessions. Run reviewer code from an independently controlled protected checkout (not the PR head or an implementation worktree); use a loopback OpenAI-compatible model endpoint and only authorized review data. No new persistent service or paid dependency is required. App/key/model configuration and actual separation remain unverified.

`node scripts/independent-review.mjs /trusted/review-policy.json --poll` or a single PR number. The protected external policy uses `appId, installationId, keyFile, model, modelEndpoint, target, policyRevision, admissions`, optional `decisions`. Each admission is created by the existing trusted coordinator as part of normal task admission, not a new routine manual approval. It binds `pr, issue, taskId, base, branch, authorizationRevision, attempt, state, expiresAt, taskSha256, writeScope, refs`. Active state, exact base/branch/repository, open Issue body SHA-256 (UTF-8), bounded paths (exact file or directory prefix ending /), and protected-base design/acceptance refs are required. Each ref contains `kind` (design or acceptance), `path, blob` (Git blob SHA at actual base), `from, to` (inclusive 1-based line numbers). Only the trusted coordinator may update policy; PR body, candidate files, Issue edits or model responses cannot authorize work. An edited task body, changed base, revoked/expired admission, absent context or out-of-scope path prevents a passing check. Critical paths also require an external `decisions` entry with `pr, base, head, record, expiresAt`. Do not use a task admission or a model PASS as a complete stage coverage certificate.

The reviewer reads the task and exact protected-base excerpts using read-only API access; diff, references, scope, task digest, authorization revision, policy revision and attempt enter the review context digest. The model receives text only; the App signs a review check at the current head. Revalidation before reuse and publication detects observed base/head/context changes; actual write/merge actions still require a trusted latest-state guard, because any asynchronous check can become stale after publication. No claim of atomic GitHub merge fencing. Preserve historical check runs and publish a blocking new result when an observed revision changes. The check's `return-to-original-task` action is only a bounded coordinator signal, not authority to change tasks.

Before making this check required, prove the actual App identity/source, protected checkout and policy isolation, missing or changed task/design/acceptance refs, expired/paused admission, write-scope violation, diff/test weakening, changed head/base/context during reuse and before publication, same-name wrong issuer, host/model failure, current-base combination and ordinary zero-approval success in an authorized isolated environment. Also verify actual check behavior when authorization is revoked after a success but before merge. The #52 independent stage-coverage and immutable acceptance evidence are separate controls; the reviewer does not certify them. Only then may the maintainer enable the exact App required check while retaining the existing Windows gate. Do not infer permission to deploy, run background polling, merge or resume M2 from this candidate. Roll back a failed migration without removing the existing protection.

Earlier review-engine comparison remains [PR-Agent](https://github.com/The-PR-Agent/pr-agent), [reviewdog](https://github.com/reviewdog/reviewdog), and [GitHub Checks API](https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-checks); the existing lightweight runner is retained to avoid a second reviewer or paid service. Historical #44 versions are traceable via Git.

### 7.2 Trusted execution guard / 可信执行门禁（隔离候选）

#52/G-A5 extends the existing trusted coordinator, not the product runtime or a new scheduler. `scripts/execution-guard.mjs` is an operator-side CLI, not callable by an untrusted implementation session. For the first pilot it accepts only `governance/gate-sandbox-*` branches, never main or automatic merge. Use the same protected review policy; add repository, active state/expiry, maxTasks/maxSeconds, executionDir and objectStore (independently owned directories outside all implementation checkouts). Admissions also include owner, maxPublishes/maxSeconds. The trusted coordinator authenticates owner/attempt and writes the request; an Agent must not have direct access to these files, the object store's config, Git credentials, or the read token. Object import is a separate trusted operation, not a candidate script. No production credentials or state are installed by this PR.

Initialize execution-state.json explicitly once from freshState() in a protected directory; never initialize on missing/corrupt state or restart. The CLI takes trusted policy/request paths, action claim/publish/complete/resume/stop/stop-task, and matching taskId/owner/attempt/authorizationRevision; publish additionally requires the exact candidate head. The exclusive directory lock serializes coordinator operations; a stale lock or pending write requires explicit reconciliation, never timeout takeover. Claim checks actual main base and open Issue body digest, exclusive writer and budget. Publication checks every linear candidate commit's changed paths, current base/task/owner/authorization, exact old remote branch and cumulative budgets; durable intent precedes an actual Git push with exact ref lease. No non-fast-forward candidate history is admitted. A failed/ambiguous push leaves intent and blocks new writes. Complete releases only the coordinator slot, not Task Accepted, and requires actual prior native execution termination (not yet connected in CLI). The reviewer reads the same active/delivered attempt state and exact published head; missing/stopped/pending state or a head pushed outside the guard cannot give a new passing check. A successful old check is not an execution grant.

Stop uses the same lock and is durable; stop-task records a sticky local task stop and retains its writer slot until termination is proven; it stops later operations once acquired, not a guarantee of instantaneous cancellation of an already in-flight network write. The trusted operator must stop the actual native session and revoke direct write credentials as needed. The CLI refuses resume until native prior-session termination can be verified (currently not connected); recovery after crash/stop requires operator reconciliation and an explicitly approved recovery, not reset or automatic claim. Time budget is elapsed time, conservatively includes idle; no automatic replenishment. Policy edits and stop requests must use the same trusted exclusive coordination boundary; direct file edits during an operation are outside the guarantee. Git branch CAS is not atomic with main-base or external-policy changes; recheck before manual merge, and do not enable unattended merge or multiple writers. OS/credential isolation, Windows power-loss durability, trusted import, actual GitHub push, native session stop and real authorization revocation are still pilot prerequisites. Local implementation edits are not prevented by a Git publication guard; only a trusted worktree/credential boundary can enforce that. Existing authorized interactive M1 work and paused M2 remain unchanged.

## 8. Engineering Control / 工程状态与独立验收

**设计与任务对账。** 拆分、接手和退出前运行 `pnpm project:coverage`。当前已核对范围为 M01。在 [99101e3 的设计](architecture/software/ENGINEERING.md) 上从 J06、J04 两张表、未编号行为、J05 与适用 DD 独立选取原行，由[检查器](../scripts/design-coverage.mjs)记录原文位置、Git blob 和验收义务。任务侧只在[现有登记](architecture/engineering-control.json)的 designTasks 引用这些义务。#37 原范围保留；#50 承接生命周期、协议、仓储、连接、集成交接，laterConditions 只保留后续触发条件。读原文时按输出的文件名和行号定位。来源变化先复读变更及其消费者，再更新锚点和任务分工，不可只刷新哈希。

遗漏、重复、错派、缺前置、擅自移入后置、用已知局部交付接受整个补项或基准漂移会阻止检查通过。实际快照此时显示 partial，百分比为空。J04 的阶段依赖单独核对，即使登记丢失了 M2 对 M01 的依赖，快照仍保留等待关系。扩展阶段时先由非实施方从原设计枚举可分别失败的结果、实际消费者和跨阶段依赖，补删项与错接反例，再接入该阶段任务。

**复验与返工。** 每个任务明确可交接结果、由哪个入口消费、允许改动哪些文件、正反例和未满足时的行为。按现场已有实现和授权选择执行者，未指派不能推定已认领。共享出口由本次整合人统一改动，其他人核实独立部分。复核人从原设计反查实际制品，固定 SHA 和命令。失败先保留可复现反例，回到对应任务修复，再用新制品独立复验。缺批准、跨范围变更及阶段决定交回维护者。

M01 提交阶段复核前运行 `pnpm project:coverage --handover`。在 [#50 现有报告](reports/WN-M01-FOUNDATION-COVERAGE.md) 逐条引用同一候选证据。原范围用 ORIGINAL，当期复验用 PASS，明确的后续条件用 HANDOFF，失败或未测保留 FAIL / NOT RUN 并阻断交接。候选必须是当前提交或仅差本报告的祖先。缺行、重复、引用文件丢失和候选变化都会阻止核对。linked 只证明索引齐全，仍须独立复读来源、测试内容、实跑输出与后置批准。报告自述和本地检查不能签发验收，#52 的受保护验证与执行门禁另验。

### 8.1 权威入口与可核对的计算

运行页 Summary 给出采集时的范围、计数、证据定位与待核对事项。可对下载的同次产物运行 `node scripts/engineering-snapshot-summary.mjs engineering-readback/engineering-snapshot.json`。范围中即使全部登记项都有记录，仍需从父目标独立检查未登记义务、交接与退出决定。只有执行授权及其现行前置能决定是否开工。

- 入口：[Engineering control snapshot](https://github.com/LordVenatagon/dsh-worknerve/actions/workflows/engineering-control.yml)。读默认分支最近成功运行的 `engineering-snapshot` artifact 内的 `engineering-snapshot.json`。按 `authorityCommit` 读取同一版本的 [能力基线](architecture/engineering-control.json)，按快照链接抽查 Issue、PR、独立验收记录与对应 Windows CI。能力基线是验收口径，不是 GitHub 项目看板的工单数量。Projects 现有 Modules / Execution / Acceptance 只做观察，不生成另一份数字。
- 完整性与可信证明复审（#52）：区分已登记范围进度、已确认阶段覆盖、正式阶段退出、开工授权。仅登记能力全部通过不能证明权威阶段目标完整；partial、未知、前置阶段无效、正式退出证据缺失不能表示阶段就绪。实际实现须对账阶段覆盖及跨阶段依赖传播；不以 Issue/Project 字段当作授权。现有脚本的 verificationComment 只校验文本与不同会话字符串，并未验证独立作者/受信签发、不可变证据摘要；现有 CI 检查校验 app/head/name 而非完整 workflow/run/job 及政策版本，均是待修复缺口，不是已启用安全保证。不得据此抹去原 #37 历史验收，也不能自动将旧证明迁移为新门禁通过。#52 独立实证前保持 Not Operational。
- 初始口径由 Issue [#37](https://github.com/LordVenatagon/dsh-worknerve/issues/37) 的 F01 骨架验收清单约束，旧 WN-ENGINEERING-01 只锚定 M0/M1 的这一项能力；WN-ENGINEERING-02 补登记 #50 的实际阶段缺口，不撤销旧事件，两个版本不比较百分点。M2–M4 没有可核验能力分母时显示 Unknown，不编百分比，不把仓库总体宣布为 0%。原 [#38](https://github.com/LordVenatagon/dsh-worknerve/pull/38) 合并和 [Pilot 02](https://github.com/LordVenatagon/dsh-worknerve/pull/39#issuecomment-7587952352) 复验记录是原始事实，不等于 #37 正式验收或本体系试运行通过。
- **基线迁移期读法（#51/#52）**。新快照若仍显示旧事件 `WN-M01-FOUNDATION-E46F538-ACCEPTED` 为 `accepted`，只表示 #37 按原口径通过。保留原独立复验和历史 1/1，新登记范围 1/2 不可与旧百分比直接比较。只有数据完整且登记项全部获验时 `registeredScopeComplete` 才为 true。在可信阶段签发输入经 #52 独立验证前，`formalExit` 保持 unverified，`ready` 保持 false。即使阶段获验，#49 恢复也须另有明确决定。
- 任务、交付、能力验收分开统计。只有基线中的能力有现行的获准验收事件，并核对独立复验证据、维护者决策、产品交付合并 SHA 已被 main 包含、对应 Windows CI 成功且必要依赖仍有效，才计入已验收。Issue 关闭、合并、CI 绿灯、任务拆分、GitHub Project 字段或执行者自报均不改变分母和正式进度。按稳定能力 ID 及唯一事件 ID 去重；同 ID 不同内容应拒绝。基线增减用新版本表达；不同版本不得直接比较百分点。
- 执行者完成交付后按既有 Issue/PR 报告，不手工填进度。经正式验收，才在现有基线文件追加具时间和证据的事件：`accepted` 包含 `id, capability, at, issue, pr, head, delivery, decisionComment, verificationComment`；独立 Issue 评论含 `Engineering verification: PASS <head>`、`Implementation session: <ref>`、`Independent verification session: <ref>`（必须不同），维护者明确决策评论含 `Engineering decision: accepted <capability> @ <delivery>`。确实回退、撤销或交付已不再有效时，按原证据追加 `revoked` 事件（`id, capability, at, issue, decisionComment`）及维护者评论 `Engineering decision: revoked <capability>`；不改旧数据或现场数字，不要求为简单进度变化另建 Issue。语义回退不能只靠 Git 祖先检测，应记录撤销；缺凭据或读取失败则不把失效或未知状态算成已验收。
- 快照由 GitHub Actions 的主线 push、Issue 事件、定时或人工触发自动生成，使用只读 GitHub 权限，不依赖 Dot、Agent 心跳或外部数据库。请求 PR 只跑计算测试，不发布权威快照。发布保留每次运行自己的快照（90 天），不用不断提交进度文件；更早的可追溯证据来自 Git 版本化能力事件、原 Issue/PR 和仍可用的 CI 记录。过期的历史快照不冒称可重建到任意时刻。真实趋势用两个以上的独立有效快照按同一分母核算，展示净增、撤销和实际耗时，样本不足不外推。
- 必须读 `generatedAt`、`authorityCommit`、`baselineId` 和 `dataHealth`。若缺产物、读取失败、部分来源缺失、存在较新的失败运行或主线已变化，必须分别报告，不显示为「正常无进展」。超过 14 小时的快照视为过期。只有证据新鲜、同基线且语义结果相同，才报告「无有效增量」。`criticalPath` 仅为已登记的最长未完成依赖链，不是工时估算。未登记范围、没有证据或受阻部分应明确标注，不能从 `ready` 推断开工授权。

独立读取命令（也可在 Actions 页面打开该运行并下载同名 artifact）：

```sh
gh run list --repo LordVenatagon/dsh-worknerve --workflow engineering-control.yml --branch main --limit 10
gh run download <run-id> --repo LordVenatagon/dsh-worknerve --name engineering-snapshot --dir ./engineering-readback
```

### 8.2 独立验收、真实试运行和交接

#52 增量反证覆盖原 V01/V03–09/V12 适用路径：独立身份及证据版本、已登记范围与设计完整性、前置阶段撤销传播、partial/缺证不得 ready。#48 原 V07 回退用例保留并复用。该复审不新增产品能力分母或改变 V11/V14 实际试运行标准。

Implemented 只表示机制实现并可运行；Verified 要求独立人员或全新 ChatGPT 会话按外部证据验证；Operational 还须通过真实持续运行，由非建设者核验并经维护者确认。禁止用测试数据、人工改快照、主观自评、历史 Pilot 完成记录或一次 CI 通过顶替真实运行。

| ID | 验收对象与可判定标准 |
| --- | --- |
| V01 | 从固定 commit 的快照复查真实 Issue、PR、Milestone、能力范围及状态；无证据的成果不计入。 |
| V02 | 后续真实任务交付后只按正常流程上报；独立观察者在 Actions 实际产物中看到自动状态变化，不手动修快照。 |
| V03 | 隔离范围提供失败或缺少独立证据的候选；确认不增加正式已验收数，且错误可见。 |
| V04 | 新增或拆分真实任务的记录不改变能力分母或已验收数；若基线本身获准变更，须显示版本变化。 |
| V05 | 重放相同事件只计一次；内容不同但 ID 相同的事件明确报错。 |
| V06 | 至少一次真实能力正式验收；独立验收者对账原决策、独立复验、合并 SHA 与 CI，模块和阶段才计入。 |
| V07 | 修改隔离依赖或撤销前置证据，未完成路径和阶段就绪随之变化；没有工期证据不显示预计日期。 |
| V08 | 用隔离撤销事件使已验收成果退出正式进度，旧证据和历史保留。 |
| V09 | 对照两个实际运行产物与原始事件还原有效增量、变动原因、基线版本和时间；过期记录明确不可完整读取。 |
| V10 | 全新独立 ChatGPT 会话仅拿仓库地址和本节，能在无上下文情况下复查并覆盖下方十个问题；答不出来如实标记。 |
| V11 | 在独立 ChatGPT Scheduled Task 中两次真实读取 Actions 产物并抽查 GitHub 原证据，记录各次时间、head、run、结果和权限限制。Dot 的自动合流检查不算。 |
| V12 | 同基线数据无变化、来源缺失、超期、部分成功和请求错误分别给出正确状态，不能把错误翻译成零进展。 |
| V13 | Dot 和外部监督者停止参与时，至少一个正常真实任务在 GitHub 侧自动产出快照；记录实际 run 和触发来源，不能用手工运行或旧运行截图代替。 |
| V14 | 至少 5 个真实任务、2 个独立模块或能力、1 次正式能力验收、1 次跨日对账；保留可复核的连续增量。样本门槛不代替 V01–V13。 |

V02、V06、V10、V11、V13、V14 必须在真实环境通过。V03–V05、V07–V08、V12 可用隔离证据验证，不能破坏正式仓库。初始验收状态：真实持续试运行尚未开始；本实现的合成测试和候选 CI 不能把任何真实场景变为 Pass。正常工程不因本专项未验收而额外停工。

**独立会话与定时任务的输入**（仅给仓库地址和本节，不给建设者的主观结论）：

> 只读本节、主线快照及其 GitHub 原证据。依次核对十项：项目已证能力与登记范围、模块及阶段状态、最近有效增量、独立验收证据、关键依赖与阻塞、后续阶段前置与单独授权、建设速度及趋势、偏差与风险、待维护者决定事项、更新时间与可信度。附来源、生成时间和基准。单次 Actions Summary 只反映该次采集，先对账最新主线、较新失败及现场决定。缺证记 Unknown，未实跑记 Not Run。首两次有效读取记录 run ID 与源证据。以后按 GOV-001 §3.1，仅对需要维护者介入或推翻关键结论的新事实发送通知。普通进展留在原记录，无变化安静退出。

后续在正常交付期间保存两次读回、跨日对账、Dot 未参与的自动更新及独立验收的证据链接。没达到真实运行门槛前保持 Not Operational；不为凑样本编造工程任务。
