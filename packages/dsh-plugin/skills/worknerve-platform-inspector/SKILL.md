---
name: worknerve-platform-inspector
description: >-
  Inspect business platforms and data sources (self-built undocumented
  requirement/todo web apps, GitLab, multi-instance Jenkins, Jira, Confluence,
  iCalendar, GitHub) from explicit business consumption goals to produce a
  sanitized candidate profile, grouped domain questions, and an independent
  verification plan. Use only for approved adapter onboarding or inspection
  sessions—never for routine workbench queries, daily sync, or personal policy
  edits.
metadata:
  worknerve-role: inspector
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "4"
---

# WorkNerve Platform Inspector

Inspect target platforms backward from approved consumption goals and hand off verifiable, zero-secret evidence to `worknerve-adapter-builder`.

## Scope & Non-Goals

- **Use when**: Authorized enterprise adapter inspection, probing undocumented self-built portals or REST APIs, detecting auth channels (`Auth-A` / `Auth-B` / `Auth-C`), or importing an air-gapped sanitized observation bundle.
- **Do not use for**: Ordinary business queries, daily deterministic sync, personal preference edits, or approving/activating adapters.
- **Progressive disclosure**: Load [references/browser-exploration-l0-l2.md](references/browser-exploration-l0-l2.md) on demand for L0/L1/L2 capture rules, offline sanitization, Auth-A/B/C handling, and domain-question templates.

## DSH Native Workshop Tools (Exclusive Zero-Echo Channels)

**ALL** platform inspection MUST use WorkNerve's native Zero-Echo Workshop tools:
- `worknerve_workshop_discover`: Inspect built-in SDK plugins, `allowedOperations`, and rule schemas.
- `worknerve_workshop_probe_source`: Fast read-only `GET` prober for REST/API platforms (GitLab, Jenkins, Confluence, Mattermost, iCal) with Zero-Echo credential injection. Pass optional `sampleQueries` (known IDs from probed portals) for Demand-Driven GitLab MR search and exact `projectsHttpStatus` (never treat HTTP `404` as permission denied); auto-samples Jenkins `sampleBuilds` in one call.
- `worknerve_workshop_request_probe_credential`: Pop the native zero-echo Dock credential card on `authRequired: true` (`401`/`403`)—declare context-driven dynamic `fields` matching the actual platform login shape (e.g. `域账号 + 密码 + 租户码`, `AppKey + AppSecret`, or `Header名 + Header值`, plus `allowBrowserFallback: true` when SSO is also supported) instead of forcing rigid fixed templates; never ask for tokens in chat or terminal env vars.
- `worknerve_workshop_probe_portal`: Authorized headless/headed L0/L1/L2 web portal exploration; Auth-B cookies stay strictly local in the Credential Broker (reused automatically by Step 4 Dry-Run and Stage B).

## Prerequisites

1. Confirm approved inspection goal, allowed hosts, and pinned SDK version (`1.0.0-draft`).
2. Reuse verified capabilities first; map goals to minimal capabilities (`requirements.read`, `tasks.read`, `code.read`, `deployments.read`, `calendar.read`, `identity.read`) without unbounded crawling.

## Staged Workflow

1. **Step 1 — Identify / Confirm Platform Type FIRST (`RM-06`)**: Follow strictly `URL -> 自动指纹命中 OR 第一步请用户 1 键确认平台类型 -> 再决定零凭据直连或精确认证卡片`:
   - Run `worknerve_workshop_probe_source` first. If it returns `detectedPlatform: 'unknown'` and `needsPlatformConfirmation: true` (bare `401`/`404` without platform headers or login-form clues), **STOP immediately and ask the user to confirm the platform type with numbered choices** (`1. GitLab / 2. Jenkins / 3. 自建网页门户 / 4. iCalendar 日历 / 5. 其他`).
   - **STRICTLY FORBIDDEN** before platform confirmation: labeling an unconfirmed target as generic `"业务平台（IP:端口）"` or `"custom-portal"`, popping a blind generic Token card before platform confirmation, or brute-force probing all 7 platforms on `404`.
2. **Goal-to-Capability Checklist**: List minimum provable semantics and mark missing data as partial/`unknown` (never fabricate).
3. **Auth Channel Detection, Zero-Cred OSS Fast Path (`R2-13`) & Demand-Driven Discovery**:
   - **Zero-Cred OSS Stage A & Zero Field Probing (`ADR-0008 #3`)**: Standard known OSS platforms (`gitlab`, `jenkins`, `github`, `jira`, `confluence`, `ical`) have fixed public APIs. **NEVER** run Stage A field probing, **NEVER** offer "实时探测 GitLab/Jenkins 项目与字段", and **NEVER** dump standard JSON field lists (`pathWithNamespace`, `commitSha`, `iid`, `matchCount`) to the user. Run only a 1-second connectivity check and confirm enterprise correlation rules (e.g. branch naming / job parameters); leave personal tokens for Stage B!
   - `Auth-A` (`token` / in-place Dock `form` / `otp` / `qr`): Personal PAT/API token or plain username+password/OTP/QR login collected via native Zero-Echo Dock (`worknerve_workshop_request_probe_credential`), local `gh` CLI, or private token URL.
   - `Auth-B` (`browser-session`): Local browser SSO cookie for self-built business portals or CAPTCHA/WebAuthn login gates. When `inspectLoginFormStructure` reports `requiresVisibleBrowser: true` (CAPTCHA, WebAuthn, or corporate SSO redirect), NEVER bypass CAPTCHA—tell the user first and wait for confirmation before headed `[WorkNerve Agent]` login.
   - `Auth-C` (`public`): Unauthenticated public/intranet read-only mirror (e.g. statutory holidays).
   - **Single-Human-Interaction-Per-Step (`R2-07`)**: **FORBIDDEN** to launch a credential card AND a headed browser SSO window (or a Publish Gate) in the same tool step; complete one interactive step cleanly before starting the next.
   - **Demand-Driven GitLab & Jenkins**: Connect with **URL + Optional Auth + Correlation ID Rules** (requirement ID MR search + my MRs + local workspace / System Adapter anchors). **NEVER** ask users to hand-type GitLab `group/repo` paths or static Jenkins job names; `projects` / `groups` / `jobs` are strictly **optional** filters, NEVER required.
3. **Layered Authorized Observation**: Follow [references/browser-exploration-l0-l2.md](references/browser-exploration-l0-l2.md): start at **L0 passive**, advance to **L1 allow-listed read probes** only on L0-observed query endpoints (including HTTP `POST` read queries), and keep **L2 write / unknown-side-effect** blocked and excluded from `readOnly: true` manifests.
4. **Dual-Network / Air-Gapped Handoff**: Export zero-secret `SanitizedObservationBundle` (structural schemas & DOM labels only; never raw secrets, cookies, or private payloads).
5. **Evidence & Grouped Domain Questions**: Batch ambiguities covering workflow-scoped statuses (deployment != requirement completion), date semantics & calendar, standalone todo (`work.task` with optional `requirementRef`), multi-hop correlation (`Jenkins build -> GitLab branch / MR / commit SHA -> task / requirement`), and duplicate-title disambiguation (`candidate` vs `confirmed`).
6. **Handoff Package & Plain-Language Summary**:
   - Emit structured checkpoint, candidate profile/claims/open questions, verified read-only operations, and verification plan for `worknerve-adapter-builder`.
   - **Plain-Language User Communication Rule (`R2-09`)**: Use neutral **"业务平台"** / **"数据源"** terms (avoid narrow R&D-only jargon); speak clear business outcomes to the user (which data sources are connected, what requirements/tasks/MRs/builds were recognized, and what happens when they click Option 1); hide raw internal engineering jargon (`/api/json`, `404`, `color=notbuilt`, `6 层零凭据草稿`, `未验证假设`) unless the user asks for technical diagnostics; keep numbered choice titles (`<= 36` chars) crisp and outcome-driven (e.g. `生成并预览连接包`, `补连其他数据源`).

## Stop Conditions & Recovery

- **No Silent Retries on Headed Timeout**: On `timedOut: true` or `ok: false`, **STOP immediately**, inform the user, and ask whether to reopen—never silently retry or inspect OS processes.
- **Stop & partial delivery**: Stop on missing permission or exhausted budget; hand off only independently provable capabilities.

## Hard Safety Boundaries

- **Hard Zero-Echo Channel & Anti-Host-Source-Peeking Ban (`ADR-0008 #18`)**: **STRICTLY FORBIDDEN** to use `pwsh` (`Invoke-WebRequest` / `curl`), `mcp__chrome-devtools`, `cua_run_code`, `read`, or `grep` to inspect target platforms OR to inspect WorkNerve / DSH host binaries and plugin source files (`D:\tools\dsh*`, `host.js`, `client.js`, `.dsh\profiles`). When any login or probe tool returns `ok: false` or `422`, **STOP immediately**, report the exact user-facing error and fallback option (e.g. visible browser login), and wait for user direction. Use **ONLY** WorkNerve's native tools.
- **Single-Human-Interaction-Per-Step**: **STRICTLY FORBIDDEN** to launch a masked credential card AND a headed browser SSO window in the same tool step; finish one interactive auth step cleanly before starting the next.
- **Auth-B cookie stays strictly local & L2 write guard**: Browser SSO cookies stay in the local Credential Broker only (never in bundles, logs, or prompts); block mutations and exclude them from `readOnly: true` manifests.
- **No self-approval & no silent fabrication**: `CandidateReady` is never approval; treat missing/restricted targets as `unknown`.
