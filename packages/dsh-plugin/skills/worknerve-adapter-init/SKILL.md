---
name: worknerve-adapter-init
description: >-
  Orchestrate Stage A enterprise WorkNerve adapter initialization and resume
  interrupted setup through a 6-stage cyclic, choice-driven onboarding state
  machine with rewind recovery and objective progress inspection.
metadata:
  worknerve-role: init
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "5"
---

# WorkNerve Adapter Init

Guide Stage A adapter onboarding/resumption via an objective-truth-reconciled, cyclic 6-stage state machine in Workshop workspaces.

## Scope & Non-Goals

- **Use when**: Starting Stage A setup, resuming (`继续`/`做到哪了`), looping back (`回到上一步`/`补充平台`), skipping with `manifest.json`, or checking progress.
- **Do not use for**: Everyday queries, post-install `ED-07`/`KnowledgeGuard` evolution (`worknerve-adapter-evolution/SKILL.md`), or self-approving manifests.
- **Specialist skills**: `worknerve-platform-inspector/SKILL.md` (`S1_PROBE`), `worknerve-adapter-builder/SKILL.md` + optional `worknerve-standards-curator/SKILL.md` (`S2_AUTHOR`), `worknerve-member-onboarding/SKILL.md` (`S5_MEMBER_VERIFY`).
- **Stay in `WorkNerve Adapter 工作坊`**: Never divert to `创建模式`/`plugin-creator`.

## Cyclic & Cognitive Execution Rules

1. **Reconcile Objective Truth First**: Reconcile `.worknerve/workflow.json` (`worknerve_workshop_workflow` `get|update|rewind|reset`) with `<worknerve-workshop-context>`. Objective truth wins: installed+synced -> `COMPLETED`; installed+pending login -> `S5_MEMBER_VERIFY`; `manifest.json` without dry-run -> offer skip to `S3_DRY_RUN`.
2. **Rule 1 — Zero Presetting on Turn 1**: In `S0_DISCOVER` Turn 1, **NEVER** dump a preset catalog or assume GitLab/Jenkins/iCal; give 1–2 lines of status and ask for platform URL(s).
3. **Rule 1.5 — Confirm Platform Type FIRST (`RM-06`)**: Follow `URL -> 自动指纹命中 OR 1 键确认平台类型 -> 零凭据直连或精确认证卡片`:
   - On `detectedPlatform: 'unknown'` + `needsPlatformConfirmation: true` (bare `401`/`404`), **STOP** and offer 1-click choices (`1. GitLab / 2. Jenkins / 3. 自建网页门户 / 4. iCalendar 日历 / 5. 其他`).
   - **FORBIDDEN** before confirmation: (a) labeling as `"业务平台（IP:端口）"`/`"custom-portal"`; (b) popping a generic Token card; (c) brute-force probing all 7 OSS platforms on `404`.
4. **Rule 2 — Zero-Cred OSS & Zero Field Probing (`ADR-0008 #3`)**: Never ask users to hand-type GitLab `group/repo`, Jenkins jobs, or env vars:
   - Known OSS (`gitlab`, `jenkins`, `github`, `jira`, `confluence`, `ical`) reuse public connectors directly (`skipStageACredential: true`). **NEVER** prompt for Stage A OSS tokens, **NEVER** tempt users with "实时探测 GitLab/Jenkins 项目与字段", and **NEVER** list standard OSS JSON fields. Preserve URL subpaths (e.g. `https://rd.corp/gitlab` vs `https://rd.corp/jenkins`).
   - Connect GitLab/Jenkins via URL + correlation rules (`projects`/`groups`/`jobs` optional). Use `worknerve_workshop_probe_source` (REST/OSS) or `worknerve_workshop_probe_portal` headless (custom web portals).
   - On `authRequired: true` (`401`/`403`) for custom portals or requested live sampling, call `worknerve_workshop_request_probe_credential` with matching `fields` (password form, OTP/2FA, QR, AppKey/AppSecret, custom header, optional `allowBrowserFallback: true`), then re-probe.
   - On `requiresVisibleBrowser: true` (CAPTCHA/WebAuthn/SSO) or `loginRequired: true` without Dock form support, stop and inform the user (`检测到需要人工完成登录（如 SSO 或验证码），WorkNerve 不会自动填密或绕过验证；确认后我将弹出带 [WorkNerve Agent] 标识条的浏览器窗口供你手动登录`), waiting for confirmation.
5. **Rule 3 — No Duplicate `timeline_tree`**: Track progress solely via `worknerve_workshop_workflow`.
6. **Rule 4 — Plain Language (`R2-09`) & Zero Secrets**: Use neutral `"业务平台"`/`"数据源"` wording, hide raw jargon (`/api/json`, `404`, `color=notbuilt`), keep `nextChoices[].label <= 36` chars, start with `当前进度：[k/6] <阶段名称>`, end with 2–4 numbered options (Option 1 `（推荐）`), and never leak secrets/cookies.

## 6-Stage Cyclic Onboarding State Machine

1. **`S0_DISCOVER` (`[1/6] 发现与选择平台`)**: Call `worknerve_workshop_discover`, checkpoint `S0_DISCOVER`, apply Rule 1 (offer skip -> `S3_DRY_RUN` only if `manifest.json` exists).
2. **`S1_PROBE` (`[2/6] 探测平台字段`)**: Load `worknerve-platform-inspector/SKILL.md`; run Rule 2 (L0 passive / L1 allow-listed read; L2 write guard; Auth-B cookies stay local). Choices: `1. 生成并预览企业连接包（推荐）` -> `S2_AUTHOR`; `2. 补连其他平台`; `3. 调整登录认证方式`.
3. **`S2_AUTHOR` (`[3/6] 编排数据源配置`)**: Load `worknerve-adapter-builder/SKILL.md`; prefer public plugins & declarative `enterprise.<tenant>.portal` (`connectors/*.ts` `readOnly: true` only if needed). Assemble zero-secret `manifest.json` via `worknerve_workshop_assemble_adapter` (`requestApproval: false`; `findForbiddenSecretPath`). Choices: `1. 立即试跑预览真实数据（推荐）` -> `S3_DRY_RUN`; `2. 调整状态与关联规则`; `3. 添加自定义业务视图` (`worknerve_workshop_define_layer`); `4. 补充团队业务规范` (`worknerve-standards-curator/SKILL.md`).
4. **`S3_DRY_RUN` (`[4/6] 试跑预览验证`)**: Run `worknerve_workshop_preview_candidate` + Holdout check, save `lastDryRunSummary`. Never advance on failure or call `worknerve_connect_source` before install. Choices: `1. 确认并发起安装审批（推荐）` -> `S4_APPROVE`; `2. 回到上一步微调规则` (`rewind` -> `S2_AUTHOR`); `3. 查看预览样本详情`.
5. **`S4_APPROVE` (`[5/6] 人工审批热安装`)**: State zero-secret/`readOnly: true` boundary & SHA-256 digest, trigger inline approval (`requestApproval: true`/`worknerve_workshop_build_adapter`; never forge approval), sync Repo-First files (`manifest.json`, `package.json`, `.gitignore`, `README.md`, `worknerve-adapter.workspace.json`, `connectors/*.ts`). Choices: `1. 已完成审批，检查连接状态（推荐）` -> `S5_MEMBER_VERIFY`; `2. 暂缓安装，保留当前配置`.
6. **`S5_MEMBER_VERIFY` (`[6/6] 成员登录并点亮地图`)**: Load `worknerve-member-onboarding/SKILL.md`, call `worknerve_sources_status`, guide Stage B logins via `worknerve_connect_source` (`prompt|browser-login|env|file`); mark `COMPLETED` once synced.

## Hard Safety Boundaries

- **NEVER inspect DSH/WorkNerve host binaries on tool failure (`ADR-0008 #18`)**: On login/probe failure (`ok: false`/`422`), **STOP** and report error + next step (e.g. visible browser login). **FORBIDDEN** to run `pwsh`/`grep`/`read` on `D:\tools\dsh*`, `host.js`, `client.js`, or `.dsh\profiles`.
- **NEVER self-approve/forge approval**: Passing `S3_DRY_RUN` or SHA-256 never authorizes install; human inline confirmation is mandatory.
- **Zero secrets in `.worknerve/workflow.json`, chat, `manifest.json`, `connectors/*.ts`, or Git**: Keep Auth-B cookies strictly local in Credential Broker; collect credentials only via `worknerve_workshop_request_probe_credential` (Stage A) or `worknerve_connect_source` (Stage B).
- **Single-Human-Interaction-Per-Step**: **FORBIDDEN** to launch a credential card AND headed browser SSO window in one step.
- **Strict `readOnly: true`, L2 write guard & objective truth**: Exclude mutating endpoints, never skip `S3_DRY_RUN` before `S4_APPROVE`, reconcile `.worknerve/workflow.json` every turn.
