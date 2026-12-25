---
name: worknerve-adapter-init
description: >-
  Orchestrate Stage A enterprise WorkNerve adapter initialization and resume
  interrupted Adapter setup through a 6-stage cyclic, choice-driven onboarding
  state machine with rewind/loop-back recovery and objective progress inspection.
metadata:
  worknerve-role: init
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "1"
---

# WorkNerve Adapter Init

Guide Stage A enterprise adapter onboarding and cross-session resumption through an objective-truth-reconciled, cyclic 6-stage state machine in trusted Workshop workspaces.

## Scope & Non-Goals

- **Use when**: Starting Stage A initialization, resuming interrupted Adapter setup (`继续` / `做到哪了`), looping back to add platforms or refine mappings (`回到上一步` / `补充平台`), skipping ahead with an existing `manifest.json` (`已有 manifest 直接试跑`), or inspecting onboarding progress.
- **Do not use for**: Everyday business queries in ordinary code workspaces, post-install `ED-07` / `KnowledgeGuard` governance (load `worknerve-adapter-evolution/SKILL.md`), or self-approving manifests.
- **On-demand specialist skills**: Read sibling skills via `<worknerve-workshop-context>` paths only when needed (`worknerve-platform-inspector/SKILL.md` at `S1_PROBE`, `worknerve-adapter-builder/SKILL.md` at `S2_AUTHOR`, `worknerve-member-onboarding/SKILL.md` at `S5_MEMBER_VERIFY`).
- **Stay in normal `WorkNerve Adapter 工作坊` chat**: Never ask users to switch DSH into a separate generic `创建模式` / `plugin-creator` mode—`S0`–`S1` run read-only probing, `S2`–`S3` author & dry-run the 6-layer Adapter, and `S4` automatically packages & registers the `@worknerve-enterprise/*` DSH plugin upon human approval.

## Cyclic & Cognitive Execution Rules

1. **Reconcile Objective Truth First**: On every entry or recovery turn, reconcile `.worknerve/workflow.json` (`worknerve_workshop_workflow` with `action: 'get' | 'update' | 'rewind' | 'reset'`) against objective facts in `<worknerve-workshop-context>` (`Installed Adapter`, `Workspace Files`, `Local CLI Hosts`, `Workflow Checkpoint`). **Objective truth always wins over stale state**:
   - Installed adapter + synced business data -> mark `COMPLETED` and fade out.
   - Installed adapter + pending member login (unless rewound to re-author) -> jump to `S5_MEMBER_VERIFY`.
   - Existing `manifest.json` on disk without dry-run evidence -> offer direct skip to `S3_DRY_RUN`.
2. **Turn Output Format (Progress Header + Hick's Law)**:
   - Start every turn with a 1-line header: `当前进度：[k/6] <阶段名称>` (e.g. `当前进度：[2/6] 探测平台字段`).
   - Show a compact factual summary (tables/bullets, never prose walls), then end with **2–4 crisp numbered options** (**Option 1 always marked `（推荐）`**).
   - Support cyclic transitions anytime: **loop-back** (`补充平台` / `微调映射`), **rewind** (`回到上一步` via `action: 'rewind'`), **skip** (`已有 manifest 直接试跑`), **reset** (`action: 'reset'`), and **interruption recovery** (`继续` / `做到哪了`).
3. **Zero Secrets Everywhere**: Never accept raw secrets in chat or write tokens, passwords, URL userinfo, or cookies into `.worknerve/workflow.json`, chat transcripts, `manifest.json`, `connectors/*.ts`, or Git repo files.

## 6-Stage Resumable Cyclic Onboarding State Machine

### 1. `S0_DISCOVER` (`[1/6] 发现与选择平台`)
- Call `worknerve_workshop_discover` (read-only), inspect `<worknerve-workshop-context>` (`Local CLI Hosts`, candidate Adapter repos, `manifest.json`), and checkpoint via `worknerve_workshop_workflow` (`action: 'update'`, `stage: 'S0_DISCOVER'`).
- Present discovered local CLI hosts (`gh` / `glab` / scoped env), candidate Adapter repos, or custom portal URL input as **2–4 numbered choices** (Option 1 `（推荐）`; include `已有 manifest 直接试跑` -> `S3_DRY_RUN` when `manifest.json` exists).

### 2. `S1_PROBE` (`[2/6] 探测平台字段`)
- Read `worknerve-platform-inspector/SKILL.md` on demand. Probe selected platforms read-only (`L0` passive / `L1` allow-listed read probes via `worknerve_workshop_probe_portal` / `worknerve_workshop_probe_browser`, L2 write guard active; Auth-B cookies stay local) and update `selectedTargets` (`status: 'probed'`).
- Show a real field & capability summary, then offer choices:
  1. `进入 6 层编排（推荐）` -> `S2_AUTHOR`
  2. `继续补充其他平台` -> `[loop]` add/probe another platform
  3. `调整认证方式（Auth-A / Auth-B / Auth-C）` -> `[loop]` re-classify auth mode in `S1_PROBE`

### 3. `S2_AUTHOR` (`[3/6] 编排 Adapter 配置`)
- Read `worknerve-adapter-builder/SKILL.md` on demand. Reuse the 6 official public plugins and declarative `enterprise.<tenant>.portal` first (adding L2 `readOnly: true` `connectors/*.ts` only when needed).
- Author/update zero-secret 6-layer `manifest.json` via `worknerve_workshop_assemble_adapter` (`requestApproval: false` while drafting) with schema + `findForbiddenSecretPath` secret checks, then offer choices:
  1. `立即试跑预览（推荐）` -> `S3_DRY_RUN`
  2. `微调需求/状态/层级映射` -> `[loop]` refine Layer 2–5 rules in `S2_AUTHOR`
  3. `添加自定义业务图层` -> `[loop]` configure Layer 6 via `worknerve_workshop_define_layer`

### 4. `S3_DRY_RUN` (`[4/6] 试跑预览验证`)
- **Mandatory programmatic verification gate**: Run read-only dry-run verification (`worknerve_workshop_dry_run` / `worknerve_workshop_preview_candidate` + independent Holdout & zero-secret check) and persist `lastDryRunSummary` (`ok`, `requirementCount`, `taskCount`, `documentCount`). Never advance to `S4_APPROVE` if verification fails.
- Show a compact summary table of mapped requirements/tasks/docs, then offer choices:
  1. `确认无误，进入人工审批安装（推荐）` -> `S4_APPROVE`
  2. `回到上一步微调映射` -> `[rewind]` call `worknerve_workshop_workflow` (`action: 'rewind'`) to `S2_AUTHOR`
  3. `查看字段差异详情` -> inspect per-source sample field mappings in `S3_DRY_RUN`

### 5. `S4_APPROVE` (`[5/6] 人工审批热安装`)
- Explain the **zero-secret & `readOnly: true` boundary** and SHA-256 digest clearly, trigger native DSH inline human approval (`worknerve_workshop_assemble_adapter` `requestApproval: true` / `worknerve_workshop_build_adapter`; **never forge approval!**), and sync Repo-First sources (`manifest.json`, `package.json`, `worknerve-adapter.workspace.json`, `connectors/*.ts`) to the workspace.
- Offer choices:
  1. `已完成审批，检查成员登录状态（推荐）` -> `S5_MEMBER_VERIFY`
  2. `暂缓安装，保留当前草稿` -> retain zero-secret draft checkpoint in `.worknerve/workflow.json`

### 6. `S5_MEMBER_VERIFY` (`[6/6] 成员登录并点亮地图`)
- Read `worknerve-member-onboarding/SKILL.md` on demand and call `worknerve_sources_status` to check reachable vs pending-login sources.
- Guide the member to the Stage B login card in `需求动态` (`打开业务地图登录`) or inline credential/SSO setup via `worknerve_connect_source` (`method: "prompt" | "browser-login" | "env" | "file"`).
- Once synced map data appears, update `worknerve_workshop_workflow` to `stage: 'COMPLETED'` and **fade out** with a calm 1-line confirmation.

## Hard Safety Boundaries

- **NEVER self-approve or forge approval**: Passing `S3_DRY_RUN` or computing a SHA-256 digest never authorizes install; human confirmation on the native inline approval card is mandatory.
- **Zero secrets in `.worknerve/workflow.json`, chat, or Git**: Scrub secret patterns, keep Auth-B cookies strictly local in the Credential Broker, and route credentials solely via `worknerve_connect_source`.
- **Strict `readOnly: true` & L2 write guard**: Exclude mutating endpoints and never bypass `S3_DRY_RUN` before `S4_APPROVE`.
- **Objective facts override stale checkpoints**: Reconcile `.worknerve/workflow.json` against live runtime/disk facts first on every turn.
