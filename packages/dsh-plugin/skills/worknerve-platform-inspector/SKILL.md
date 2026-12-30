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

- **Use when**: Authorized enterprise adapter inspection, probing undocumented self-built portals/REST APIs, detecting auth channels (`Auth-A` / `Auth-B` / `Auth-C`), or importing a sanitized observation bundle.
- **Do not use for**: Ordinary business queries, daily sync, personal preference edits, or approving/activating adapters.
- **Progressive disclosure**: Load [references/browser-exploration-l0-l2.md](references/browser-exploration-l0-l2.md) on demand for L0/L1/L2 capture rules, offline sanitization, Auth-A/B/C handling, and domain-question templates.

## DSH Native Workshop Tools (Exclusive Zero-Echo Channels)

**ALL** platform inspection MUST use WorkNerve's native Zero-Echo Workshop tools:
- `worknerve_workshop_discover`: Inspect built-in SDK plugins, `allowedOperations`, and rule schemas.
- `worknerve_workshop_probe_source`: Fast read-only `GET` prober for REST/API platforms (GitLab, Jenkins, Confluence, Mattermost, iCal) with Zero-Echo credential injection, optional `sampleQueries`, exact `projectsHttpStatus`, and Jenkins `sampleBuilds`.
- `worknerve_workshop_request_probe_credential`: Pop the native zero-echo Dock credential card on `authRequired: true` (`401`/`403`) with context-driven dynamic `fields` (plus `allowBrowserFallback: true` when SSO applies); never ask for tokens in chat or env vars.
- `worknerve_workshop_probe_portal`: Authorized headless/headed L0/L1/L2 web portal exploration; Auth-B cookies stay strictly local in the Credential Broker.

## Prerequisites

1. Confirm approved inspection goal, allowed hosts, and pinned SDK version (`1.0.0-draft`).
2. Map goals to minimal capabilities (`requirements.read`, `tasks.read`, `code.read`, `deployments.read`, `calendar.read`, `identity.read`) without unbounded crawling.

## Staged Workflow

1. **Step 1 — Confirm Platform Type FIRST (`RM-06`)**: Follow `URL -> 自动指纹命中 OR 第一步 1 键确认平台类型 -> 再零凭据直连或精确认证卡片`.
   - Call `worknerve_workshop_probe_source` first. On `detectedPlatform: 'unknown'` + `needsPlatformConfirmation: true`, **STOP immediately and ask the user to confirm the platform type** (`1. GitLab / 2. Jenkins / 3. 自建网页门户 / 4. iCalendar 日历 / 5. 其他`).
   - **FORBIDDEN** before confirmation: generic `"业务平台（IP:端口）"` / `"custom-portal"` labels, blind Token cards, or brute-force probing all platforms on `404`.
2. **Goal-to-Capability Checklist**: List minimum provable semantics; mark missing data as `unknown` (never fabricate).
3. **Auth Channel, Zero-Cred OSS Fast Path (`R2-13`) & Demand-Driven Discovery**:
   - **Zero-Cred OSS & Zero Field Probing (`ADR-0008 #3`)**: Known OSS platforms (`gitlab`, `jenkins`, `github`, `jira`, `confluence`, `ical`) have fixed public APIs. **NEVER** run Stage A field probing, **NEVER** offer "实时探测 GitLab/Jenkins 项目与字段", and **NEVER** dump raw JSON field lists (`pathWithNamespace`, `commitSha`, `iid`, `matchCount`). Run only a 1-second connectivity check + confirm enterprise correlation rules; leave personal tokens for Stage B.
   - `Auth-A` (`token` / `form` / `otp` / `qr`): Collected via native Zero-Echo Dock (`worknerve_workshop_request_probe_credential`) or local CLI.
   - `Auth-B` (`browser-session`): Local browser SSO cookie for self-built portals or CAPTCHA/WebAuthn gates. When `inspectLoginFormStructure` reports `requiresVisibleBrowser: true`, NEVER bypass CAPTCHA—inform user and wait for confirmation before headed login.
   - `Auth-C` (`public`): Public/intranet read-only mirror (e.g. statutory holidays).
   - **Single-Human-Interaction-Per-Step (`R2-07`)**: **FORBIDDEN** to open a credential card AND a headed browser SSO window (or Publish Gate) in the same tool step.
   - **Demand-Driven GitLab & Jenkins**: Connect with **URL + Optional Auth + Correlation ID Rules**. `projects` / `groups` / `jobs` are strictly **optional** filters—never force manual hand-typing.
4. **Layered Authorized Observation**: Follow [references/browser-exploration-l0-l2.md](references/browser-exploration-l0-l2.md): **L0 passive** -> **L1 allow-listed read probes** (including read `POST` queries); keep **L2 writes** blocked and excluded from `readOnly: true` manifests.
5. **Air-Gapped Handoff & Grouped Domain Questions**: Export zero-secret `SanitizedObservationBundle`. Batch ambiguities on status semantics (deploy != requirement completion), dates/calendar, standalone todos (`work.task`), multi-hop correlation (`Jenkins -> GitLab branch/MR/SHA -> task/requirement`), and duplicate-title disambiguation (`candidate` vs `confirmed`).
6. **Plain-Language Handoff (`R2-09`)**: Use neutral **"业务平台"** / **"数据源"** terms; report clear business outcomes; hide raw engineering jargon (`/api/json`, `404`, `color=notbuilt`) unless asked; keep numbered choices `<= 36` chars and outcome-driven.

## Stop Conditions

- **No Silent Retries**: On `timedOut: true` or `ok: false`, **STOP immediately**, report the error, and wait for user direction.

## Hard Safety Boundaries

- **Zero-Echo & Anti-Host-Source-Peeking Ban (`ADR-0008 #18`)**: **STRICTLY FORBIDDEN** to use `pwsh` (`Invoke-WebRequest` / `curl`), `mcp__chrome-devtools`, `cua_run_code`, `read`, or `grep` to inspect target platforms OR WorkNerve/DSH host binaries and plugin source files (`D:\tools\dsh*`, `host.js`, `client.js`, `.dsh\profiles`). On `ok: false` or `422`, **STOP immediately**, report exact error & fallback option (e.g. visible browser login), and wait.
- **Auth-B Cookie Local-Only & No Self-Approval**: Keep SSO cookies in the local Credential Broker only; `CandidateReady` is never approval; treat restricted targets as `unknown`.
