---
name: worknerve-adapter-init
description: >-
  Orchestrate Stage A enterprise WorkNerve adapter initialization and resume
  interrupted Adapter setup through a 6-stage cyclic, choice-driven onboarding
  state machine with rewind/loop-back recovery and objective progress inspection.
metadata:
  worknerve-role: init
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "5"
---

# WorkNerve Adapter Init

Guide Stage A enterprise adapter onboarding and resumption through an objective-truth-reconciled, cyclic 6-stage state machine in trusted Workshop workspaces.

## Scope & Non-Goals

- **Use when**: Starting Stage A setup, resuming (`继续` / `做到哪了`), looping back (`回到上一步` / `补充平台`), skipping with `manifest.json` (`已有配置直接试跑`), or checking progress.
- **Do not use for**: Everyday business queries, post-install `ED-07` / `KnowledgeGuard` governance (`worknerve-adapter-evolution/SKILL.md`), or self-approving manifests.
- **Specialist skills** (load via `<worknerve-workshop-context>`): `worknerve-platform-inspector/SKILL.md` (`S1_PROBE`), `worknerve-adapter-builder/SKILL.md` + optional `worknerve-standards-curator/SKILL.md` (`S2_AUTHOR`), `worknerve-member-onboarding/SKILL.md` (`S5_MEMBER_VERIFY`).
- **Stay in `WorkNerve Adapter 工作坊` chat**: Never divert users to `创建模式` / `plugin-creator`.

## Cyclic & Cognitive Execution Rules

1. **Reconcile Objective Truth First**: Reconcile `.worknerve/workflow.json` (`worknerve_workshop_workflow` `get | update | rewind | reset`) against `<worknerve-workshop-context>`. Objective truth wins: installed + synced -> `COMPLETED`; installed + pending login -> `S5_MEMBER_VERIFY`; `manifest.json` without dry-run -> offer skip to `S3_DRY_RUN`.
2. **Rule 1 — Zero Presetting on Turn 1**: In `S0_DISCOVER` Turn 1, **NEVER** dump a preset catalog or pre-assume GitLab/Jenkins/iCal. Give a 1–2 line objective status and ask for the first platform URL(s).
3. **Rule 1.5 — Step 1 = Identify / Confirm Platform Type FIRST (`RM-06`)**: Follow strictly `URL -> 自动指纹命中 OR 第一步请用户 1 键确认平台类型 -> 再决定零凭据直连或精确认证卡片`:
   - When `worknerve_workshop_probe_source` returns `detectedPlatform: 'unknown'` + `needsPlatformConfirmation: true` (bare `401`/`404` with no platform header/body/login-form clue), **STOP and ask the user to confirm the platform type in 1 click using numbered choices** (`1. GitLab / 2. Jenkins / 3. 自建网页门户 / 4. iCalendar 日历 / 5. 其他`).
   - **STRICTLY FORBIDDEN** before platform confirmation: (a) labeling an unconfirmed target as generic `"业务平台（IP:端口）"` or `"custom-portal"`; (b) popping a blind generic Token credential card before confirming the platform type; (c) brute-force probing all 7 OSS platforms on a `404` root response.
4. **Rule 2 — Zero-Cred OSS Onboarding & Strict `URL -> Platform Confirmed -> Minimal Auth -> Demand-Driven Discovery` Order**: Never ask users to hand-type GitLab `group/repo` paths, static Jenkins job names, or terminal env vars:
   - **Zero-Cred OSS Stage A & Zero Field Probing (`ADR-0008 #3`)**: Standard known OSS platforms (`gitlab`, `jenkins`, `github`, `jira`, `confluence`, `ical`) reuse public connectors directly by URL + enterprise correlation rules (`skipStageACredential: true`). **NEVER** prompt users for Stage A OSS tokens, **NEVER** tempt users with "实时探测 GitLab/Jenkins 项目与字段", and **NEVER** list standard OSS JSON fields to the user. Preserving subpaths (e.g. `https://rd.corp/gitlab` vs `https://rd.corp/jenkins`) is mandatory.
   - Connect GitLab/Jenkins via **URL + Optional Auth + Correlation ID Rules** (Demand-Driven: requirement/task ID MR search via `sampleQueries` + my MRs + local workspace / System Adapter anchors); `projects` / `groups` / `jobs` are strictly **optional** filters, NEVER required.
   - Run `worknerve_workshop_probe_source` (REST/GitLab/Jenkins/Jira/Confluence/Mattermost/iCal; pass `sampleQueries` for GitLab; Jenkins auto-samples `sampleBuilds`) or `worknerve_workshop_probe_portal` headless (custom web portals).
   - On `authRequired: true` (`401`/`403`) for custom portals or when the user asks for live sampling: **IMMEDIATELY** call `worknerve_workshop_request_probe_credential`—declare dynamic `fields` matching the actual platform login shape (plain username+password form, OTP/2FA, QR code, `AppKey + AppSecret`, or `Header名 + Header值`, plus optional `allowBrowserFallback: true`), then re-run `probe_source`.
   - On `requiresVisibleBrowser: true` (CAPTCHA / WebAuthn / corporate SSO redirect) or `loginRequired: true` without in-place Dock form support: stop, inform the user (`检测到需要人工完成登录（如 SSO 或验证码），WorkNerve 不会自动填密或绕过验证；确认后我将弹出带 [WorkNerve Agent] 标识条的浏览器窗口供你手动登录`), and wait for confirmation before headed login.
4. **Rule 3 — No Duplicate `timeline_tree`**: Progress is tracked by `worknerve_workshop_workflow`; **do NOT** create redundant `timeline_tree` / `timeline_tasks`.
5. **Rule 4 — Plain-Language User Communication (`R2-09`)**:
   - Use neutral **"业务平台"** / **"数据源"** terminology everywhere (avoid narrow R&D-only jargon).
   - Speak clear business outcomes (which business platforms / data sources are connected, what business items were recognized, and what clicking Option 1 will do).
   - Hide raw engineering jargon (`/api/json`, `404`, `color=notbuilt`, `6 层零凭据草稿`, `未验证假设`, `Adapter 工作坊`) from normal summaries unless technical diagnostics are requested.
   - Keep numbered choice titles (`nextChoices[].label`, `<= 36` chars) crisp and outcome-driven (e.g. `生成并预览连接包`, `补连其他数据源`, `确认并发起安装审批`).
6. **Output & Zero Secrets**: Start each turn with `当前进度：[k/6] <阶段名称>`, stay concise, end with **2–4 numbered options** (Option 1 `（推荐）`), and never write secrets or cookies in chat, `.worknerve/workflow.json`, `manifest.json`, `connectors/*.ts`, or Git.

## 6-Stage Resumable Cyclic Onboarding State Machine

### 1. `S0_DISCOVER` (`[1/6] 发现与选择平台`)
- Call `worknerve_workshop_discover` and checkpoint (`worknerve_workshop_workflow` `stage: 'S0_DISCOVER'`). Apply **Rule 1** (offer `已有配置直接试跑预览` -> `S3_DRY_RUN` only when `manifest.json` exists).

### 2. `S1_PROBE` (`[2/6] 探测平台字段`)
- Read `worknerve-platform-inspector/SKILL.md` on demand and run **Rule 2** (`probe_source` / `request_probe_credential` / `probe_portal`; L0 passive / L1 allow-listed read; L2 write guard active; Auth-B cookies stay local). Mark `probed` only after verified read discovery.
- Summarize connected platforms & recognized business items in plain language, then choices: `1. 生成并预览企业连接包（推荐）` -> `S2_AUTHOR`; `2. 补连其他平台` -> `[loop]`; `3. 调整登录认证方式` -> `[loop]`.

### 3. `S2_AUTHOR` (`[3/6] 编排数据源配置`)
- Read `worknerve-adapter-builder/SKILL.md` on demand. Reuse the 6 public plugins and declarative `enterprise.<tenant>.portal` first (`connectors/*.ts` `readOnly: true` only when needed).
- Assemble zero-secret `manifest.json` via `worknerve_workshop_assemble_adapter` (`requestApproval: false` while drafting; `findForbiddenSecretPath` checked), then offer: `1. 立即试跑预览真实数据（推荐）` -> `S3_DRY_RUN`; `2. 调整状态与关联规则` -> `[loop]`; `3. 添加自定义业务视图` (`worknerve_workshop_define_layer`); `4. 补充团队业务规范` (`worknerve-standards-curator/SKILL.md`, optional).

### 4. `S3_DRY_RUN` (`[4/6] 试跑预览验证`)
- Run `worknerve_workshop_preview_candidate` + Holdout check and save `lastDryRunSummary`. Never advance on failure; **NEVER** call `worknerve_connect_source` before install completes.
- Summarize previewed business items, then offer: `1. 确认并发起安装审批（推荐）` -> `S4_APPROVE`; `2. 回到上一步微调规则` (`rewind` -> `S2_AUTHOR`); `3. 查看预览样本详情`.

### 5. `S4_APPROVE` (`[5/6] 人工审批热安装`)
- Explain the zero-secret & `readOnly: true` boundary and SHA-256 digest, trigger native inline approval (`requestApproval: true` / `worknerve_workshop_build_adapter`; **never forge approval**), and sync Repo-First files (`manifest.json`, `package.json`, `.gitignore`, `README.md`, `worknerve-adapter.workspace.json`, `connectors/*.ts`).
- Offer: `1. 已完成审批，检查连接状态（推荐）` -> `S5_MEMBER_VERIFY`; `2. 暂缓安装，保留当前配置`.

### 6. `S5_MEMBER_VERIFY` (`[6/6] 成员登录并点亮地图`)
- Read `worknerve-member-onboarding/SKILL.md` on demand, call `worknerve_sources_status`, and guide remaining Stage B logins via `worknerve_connect_source` (`method: "prompt" | "browser-login" | "env" | "file"`). Once synced data appears, set `stage: 'COMPLETED'` and fade out in 1 line.

## Hard Safety Boundaries

- **NEVER inspect DSH / WorkNerve host binaries on tool failure (`ADR-0008 #18`)**: If any login or probe tool fails (`ok: false` / `422`), **STOP immediately** and report the returned error and actionable next step (such as visible browser login). **STRICTLY FORBIDDEN** to run `pwsh`/`grep`/`read` on `D:\tools\dsh*`, `host.js`, `client.js`, or `.dsh\profiles`.
- **NEVER self-approve or forge approval**: Passing `S3_DRY_RUN` or computing a SHA-256 digest never authorizes install; human confirmation on the inline approval card is mandatory.
- **Zero secrets in `.worknerve/workflow.json`, chat, or Git**: Keep Auth-B cookies strictly local in the Credential Broker; collect credentials solely via `worknerve_workshop_request_probe_credential` (Stage A) or `worknerve_connect_source` (Stage B).
- **Single-Human-Interaction-Per-Step**: **FORBIDDEN** to launch a credential card AND a headed browser SSO window in the same tool step; finish one interactive auth step before starting the next.
- **Strict `readOnly: true`, L2 write guard & objective truth**: Exclude mutating endpoints, never skip `S3_DRY_RUN` before `S4_APPROVE`, and reconcile `.worknerve/workflow.json` against live facts every turn.
