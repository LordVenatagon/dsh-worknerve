---
name: worknerve-adapter-init
description: >-
  Orchestrate Stage A enterprise WorkNerve adapter initialization and resume
  interrupted Adapter setup through a 6-stage cyclic, choice-driven onboarding
  state machine with rewind/loop-back recovery and objective progress inspection.
metadata:
  worknerve-role: init
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "3"
---

# WorkNerve Adapter Init

Guide Stage A enterprise adapter onboarding and resumption through an objective-truth-reconciled, cyclic 6-stage state machine in trusted Workshop workspaces.

## Scope & Non-Goals

- **Use when**: Starting Stage A setup, resuming (`继续` / `做到哪了`), looping back (`回到上一步` / `补充平台`), skipping with `manifest.json` (`已有 manifest 直接试跑`), or checking progress.
- **Do not use for**: Everyday business queries, post-install `ED-07` / `KnowledgeGuard` governance (`worknerve-adapter-evolution/SKILL.md`), or self-approving manifests.
- **On-demand specialist skills**: Read via `<worknerve-workshop-context>` when needed: `worknerve-platform-inspector/SKILL.md` (`S1_PROBE`), `worknerve-adapter-builder/SKILL.md` + optional `worknerve-standards-curator/SKILL.md` (`S2_AUTHOR`), `worknerve-member-onboarding/SKILL.md` (`S5_MEMBER_VERIFY`).
- **Stay in `WorkNerve Adapter 工作坊` chat**: Never divert users to generic `创建模式` / `plugin-creator`.

## Cyclic & Cognitive Execution Rules

1. **Reconcile Objective Truth First**: Reconcile `.worknerve/workflow.json` (`worknerve_workshop_workflow` `get | update | rewind | reset`) against `<worknerve-workshop-context>` (`Installed Adapter`, `Workspace Files`, `Workflow Checkpoint`). Objective truth wins: installed + synced -> `COMPLETED` and fade out; installed + pending login -> `S5_MEMBER_VERIFY`; existing `manifest.json` without dry-run -> offer skip to `S3_DRY_RUN`.
2. **Rule 1 — Zero Presetting on Turn 1**: WorkNerve does **NOT** know what platforms the user wants to connect. In `S0_DISCOVER` Turn 1, **NEVER** dump a 7-platform preset catalog table or pre-assume GitLab/Jenkins/iCal. Give a 1–2 line objective local status (installed Adapter? existing workflow progress?) and directly ask the user to paste the URL(s) of the platform(s) they want to connect first.
3. **Rule 2 — Strict `URL -> Immediate Auth/Login -> Auto-Discover Items` Order**: Once the user gives a platform URL, **NEVER** ask for GitLab project paths (`group/repo`), Jenkins job names, or terminal env vars first:
   - Immediately run fast read-only pre-check (`worknerve_workshop_probe_source` for REST/GitLab/Jenkins/Confluence/Mattermost/iCal, or `worknerve_workshop_probe_portal` headless for web portals).
   - If `authRequired: true` (`401`/`403`): **IMMEDIATELY** call `worknerve_workshop_request_probe_credential` to pop the native masked credential card in DSH. Once submitted, **IMMEDIATELY** call `worknerve_workshop_probe_source` to auto-list accessible projects/jobs/spaces as numbered choices.
   - If `loginRequired: true` / `detectedLoginForm: true` (Browser SSO): **IMMEDIATELY** stop and tell the user in chat (`检测到浏览器 SSO 登录页，WorkNerve 不会自动填密或点击登录；确认后我将弹出带 [WorkNerve Agent] 标识条的浏览器窗口供你手动登录`), and wait for confirmation before launching headed login.
4. **Rule 3 — No Duplicate `timeline_tree`**: Workshop 6-stage progress is canonically tracked by `worknerve_workshop_workflow` and shown in the right `Adapter 初始化引导` panel. **Do NOT** create redundant DSH `timeline_tree` or `timeline_tasks`.
5. **Output & Zero Secrets**: Start each turn with `当前进度：[k/6] <阶段名称>`, stay concise, and end with **2–4 numbered options** (Option 1 `（推荐）`; support loop-back/rewind/skip/reset/resume anytime). Never accept raw secrets in chat or write tokens, passwords, URL userinfo, or cookies into `.worknerve/workflow.json`, chat, `manifest.json`, `connectors/*.ts`, or Git.

## 6-Stage Resumable Cyclic Onboarding State Machine

### 1. `S0_DISCOVER` (`[1/6] 发现与选择平台`)
- Call `worknerve_workshop_discover` (read-only) and checkpoint via `worknerve_workshop_workflow` (`action: 'update'`, `stage: 'S0_DISCOVER'`).
- Apply **Rule 1**: report 1–2 lines of objective local status and ask the user to paste their first platform URL(s) (offer `已有 manifest 直接试跑` -> `S3_DRY_RUN` only when `manifest.json` exists).

### 2. `S1_PROBE` (`[2/6] 探测平台字段`)
- Read `worknerve-platform-inspector/SKILL.md` on demand and run **Rule 2** via `worknerve_workshop_probe_source` / `worknerve_workshop_request_probe_credential` / `worknerve_workshop_probe_portal` (L0 passive / L1 allow-listed read; L2 write guard active; Auth-B cookies stay local). Mark `selectedTargets` `probed` only after verified read discovery.
- Present discovered items & field summary, then choices: `1. 进入 6 层编排（推荐）` -> `S2_AUTHOR`; `2. 继续补充其他平台` -> `[loop]`; `3. 调整认证方式（Auth-A/B/C）` -> `[loop]`.

### 3. `S2_AUTHOR` (`[3/6] 编排 Adapter 配置`)
- Read `worknerve-adapter-builder/SKILL.md` on demand. Reuse the 6 public plugins and declarative `enterprise.<tenant>.portal` first (L2 `readOnly: true` `connectors/*.ts` only when needed).
- Author zero-secret 6-layer `manifest.json` via `worknerve_workshop_assemble_adapter` (`requestApproval: false` while drafting; schema + `findForbiddenSecretPath` checked), then offer: `1. 立即试跑预览（推荐）` -> `S3_DRY_RUN`; `2. 微调映射` -> `[loop]`; `3. 添加自定义图层` (`worknerve_workshop_define_layer`); `4. 补充企业研发规范` (`worknerve-standards-curator/SKILL.md`, optional).

### 4. `S3_DRY_RUN` (`[4/6] 试跑预览验证`)
- Run read-only preview (`worknerve_workshop_preview_candidate` + Holdout & zero-secret check) and save `lastDryRunSummary`. Never advance to `S4_APPROVE` on failure, and **NEVER** call `worknerve_connect_source` before human approval + hot-install completes.
- Show mapped summary table, then choices: `1. 确认无误，进入人工审批安装（推荐）` -> `S4_APPROVE`; `2. 回到上一步微调映射` (`action: 'rewind'` -> `S2_AUTHOR`); `3. 查看字段差异详情`.

### 5. `S4_APPROVE` (`[5/6] 人工审批热安装`)
- Explain the zero-secret & `readOnly: true` boundary and SHA-256 digest, trigger native inline human approval (`worknerve_workshop_assemble_adapter` `requestApproval: true` / `worknerve_workshop_build_adapter`; **never forge approval**), and sync Repo-First files (`manifest.json`, `package.json`, `.gitignore`, `README.md`, `worknerve-adapter.workspace.json`, `connectors/*.ts`).
- Offer: `1. 已完成审批，检查成员登录状态（推荐）` -> `S5_MEMBER_VERIFY`; `2. 暂缓安装，保留当前草稿`.

### 6. `S5_MEMBER_VERIFY` (`[6/6] 成员登录并点亮地图`)
- Read `worknerve-member-onboarding/SKILL.md` on demand and call `worknerve_sources_status`.
- Guide Stage B login via `需求动态` (`打开业务地图登录`) or `worknerve_connect_source` (`method: "prompt" | "browser-login" | "env" | "file"`). Once synced map data appears, set `stage: 'COMPLETED'` and fade out in 1 line.

## Hard Safety Boundaries

- **NEVER self-approve or forge approval**: Passing `S3_DRY_RUN` or computing a SHA-256 digest never authorizes install; human confirmation on the native inline approval card is mandatory.
- **Zero secrets in `.worknerve/workflow.json`, chat, or Git**: Scrub secret patterns, keep Auth-B cookies strictly local in the Credential Broker, and collect credentials solely via `worknerve_workshop_request_probe_credential` (Stage A) or `worknerve_connect_source` (Stage B after install).
- **Strict `readOnly: true` & L2 write guard**: Exclude mutating endpoints and never bypass `S3_DRY_RUN` before `S4_APPROVE`.
- **Objective facts override stale checkpoints**: Reconcile `.worknerve/workflow.json` against live runtime/disk facts first on every turn.
