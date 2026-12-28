---
name: worknerve-platform-inspector
description: >-
  Inspect enterprise R&D platforms (self-built undocumented requirement/todo web
  apps, GitLab, multi-instance Jenkins, iCalendar, GitHub) from explicit
  business consumption goals to produce a sanitized candidate profile,
  grouped domain questions, and an independent verification plan. Use only for
  approved adapter onboarding or inspection sessions—never for routine
  workbench queries, daily sync, or personal policy edits.
metadata:
  worknerve-role: inspector
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "2"
---

# WorkNerve Platform Inspector

Inspect target platforms backward from approved user consumption goals and hand off verifiable, zero-secret evidence to `worknerve-adapter-builder`.

## Scope & Non-Goals

- **Use when**: Authorized enterprise adapter inspection, probing undocumented self-built portals or REST APIs, detecting auth channels (`Auth-A` / `Auth-B` / `Auth-C`), or importing an air-gapped sanitized observation bundle.
- **Do not use for**: Ordinary business queries, daily deterministic sync, personal preference edits, or approving/activating adapters.
- **Progressive disclosure**: Load [references/browser-exploration-l0-l2.md](references/browser-exploration-l0-l2.md) on demand for L0/L1/L2 capture rules, offline sanitization, Auth-A/B/C handling, and domain-question templates.

## DSH Native Workshop Tools (Exclusive Zero-Echo Channels)

**ALL** platform inspection MUST use WorkNerve's native Zero-Echo Workshop tools:
- `worknerve_workshop_discover`: Inspect built-in SDK plugins, `allowedOperations`, and rule schemas.
- `worknerve_workshop_probe_source`: Fast read-only `GET` pre-check & post-auth discovery for REST/API platforms (GitLab, Jenkins, Confluence, Mattermost, iCal) with Zero-Echo credential injection.
- `worknerve_workshop_request_probe_credential`: Pop the native masked credential card in DSH whenever `worknerve_workshop_probe_source` returns `authRequired: true` (`401`/`403`)—never ask users to paste tokens in chat or set terminal env vars.
- `worknerve_workshop_probe_portal`: Run authorized headless/headed L0/L1/L2 exploration on web portals; Auth-B cookies stay strictly local in the Credential Broker and never enter model context.

## Prerequisites

1. Confirm approved inspection goal, allowed scope/hosts, and pinned SDK version (`1.0.0-draft`).
2. Check existing approved public/enterprise profiles first and reuse verified capabilities before probing.
3. Map goals to minimal capabilities (`requirements.read`, `tasks.read`, `code.read`, `deployments.read`, `calendar.read`, `identity.read`). Never crawl unbounded APIs.

## Staged Workflow

1. **Goal-to-Capability Checklist**: List minimum provable semantics and fallback behavior when data is missing (mark partial/`unknown`; never fabricate).
2. **Auth Channel Detection**: Classify each source instance as:
   - `Auth-A` (`token`): Personal PAT / API token (via `worknerve_workshop_request_probe_credential`), local CLI login (`gh`), or private token-bearing URL.
   - `Auth-B` (`browser-session`): Local personal browser SSO session cookie for self-built platforms without PAT. When headless probe reports `loginRequired: true` / `detectedLoginForm: true`, tell the user first and wait for confirmation before opening the headed `[WorkNerve Agent]` window.
   - `Auth-C` (`public`): Unauthenticated public/intranet read-only mirror (e.g. statutory holidays).
3. **Layered Authorized Observation**: Follow [references/browser-exploration-l0-l2.md](references/browser-exploration-l0-l2.md):
   - Start at **L0 passive** observation across list/detail/pagination views.
   - Advance to **L1 allow-listed read probes** only on L0-observed query endpoints (including HTTP `POST` read queries common in self-built platforms).
   - Keep **L2 write / unknown-side-effect** operations blocked by default; never admit them into `readOnly: true` sync manifests.
4. **Dual-Network / Air-Gapped Handoff**: In isolated intranets without model access, export a zero-secret `SanitizedObservationBundle` (structural schemas, pagination hints, DOM labels only—never raw secrets, cookies, or private payloads).
5. **Evidence & Grouped Domain Questions**: Batch unresolved domain ambiguities into concise grouped questions covering:
   - Workflow-scoped status/phase meanings (deployment success never equals requirement completion).
   - Date semantics (planned vs actual vs forecast, business time zone, corporate calendar).
   - Standalone todo (`work.task` with optional `requirementRef`) vs linked task, plus restricted-target privacy.
   - Multi-hop correlation clues (`Jenkins build -> GitLab branch / MR / commit SHA -> task / requirement`) and duplicate-title disambiguation (`candidate` vs `confirmed`).
6. **Handoff Package**: Emit inspection checkpoint, candidate profile/claims/open questions, verified read-only operation candidates, and an independent verification plan for `worknerve-adapter-builder`.

## Stop Conditions & Recovery

- **No Silent Retries on Headed Timeout**: If headed login via `worknerve_workshop_probe_portal` returns `timedOut: true` or `ok: false`, **STOP immediately**, explain that the `[WorkNerve Agent]` window closed after timeout without login, and ask whether to reopen—**NEVER** silently retry, loop, or inspect OS processes.
- **Stop & partial delivery**: Stop on missing permission, exhausted budget, or no safe read path; hand off only independently provable capabilities and resume from trusted checkpoints (never auto-replay live requests).

## Hard Safety Boundaries

- **Hard Zero-Echo Channel Ban**: **STRICTLY FORBIDDEN** to use `pwsh` (`Invoke-WebRequest` / `curl`), `mcp__chrome-devtools`, or `cua_run_code` to visit, click login on, or inspect network cookies/headers of target enterprise platforms—those bypass WorkNerve's Zero-Echo sanitizer and leak cookies/passwords into LLM context! Use **ONLY** `worknerve_workshop_probe_source`, `worknerve_workshop_probe_portal`, and `worknerve_workshop_request_probe_credential`.
- **Auth-B cookie stays strictly local**: Browser SSO cookies remain in the local Credential Broker callback only. Never write cookies, tokens, or private URLs into bundles, artifacts, logs, or model prompts; expire fail-closed and never bypass MFA.
- **L2 write guard**: Block mutations and unknown side effects by default; strictly exclude them from `readOnly: true` adapter manifests.
- **No self-approval & no silent fabrication**: Inspector `CandidateReady` is never approval or authorization; treat missing/restricted targets as `unknown` without inventing parent requirements or leaking existence.
