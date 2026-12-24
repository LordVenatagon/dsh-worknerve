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
  worknerve-asset-revision: "1"
---

# WorkNerve Platform Inspector

Inspect target platforms backward from approved user consumption goals and hand off verifiable, zero-secret evidence to `worknerve-adapter-builder`.

## Scope & Non-Goals

- **Use when**: Starting or extending an authorized enterprise adapter inspection, probing undocumented self-built web platforms, detecting auth channels (`Auth-A` / `Auth-B` / `Auth-C`), or importing an air-gapped sanitized observation bundle.
- **Do not use for**: Ordinary business queries, daily deterministic sync, editing personal preferences, or approving/activating adapters.
- **Progressive disclosure**: Load [references/browser-exploration-l0-l2.md](references/browser-exploration-l0-l2.md) on demand for L0/L1/L2 browser capture rules, offline sanitization, Auth-A/B/C handling, and domain-question templates.

## DSH Native Workshop Tools

When running inside DSH Workshop, prefer these compact native tools (keep context small):
- `worknerve_workshop_discover`: Inspect built-in SDK plugins, exact `allowedOperations`, and rule schemas in one call.
- `worknerve_workshop_probe_portal`: Run headless L0/L1/L2 browser exploration on a self-built web portal; Auth-B cookies stay strictly local on disk and are never returned to the model.

## Prerequisites

1. Confirm an explicit approved inspection goal, allowed scope/hosts, and pinned SDK version (`1.0.0-draft`).
2. Check existing approved public/enterprise profiles first and reuse verified capabilities before probing.
3. Map the user's goal to minimal required capabilities (e.g., `requirements.read`, `tasks.read`, `code.read`, `deployments.read`, `calendar.read`, `identity.read`). Never crawl unbounded APIs just because endpoints exist.

## Staged Workflow

1. **Goal-to-Capability Checklist**: List minimum provable semantics and acceptable fallback behavior when a source or capability is missing (mark partial/unknown; never fabricate).
2. **Auth Channel Detection**: Classify each source instance as:
   - `Auth-A` (`token`): Personal PAT / API token / local CLI login (e.g. `gh`) / private token-bearing URL.
   - `Auth-B` (`browser-session`): Local personal browser SSO session cookie for self-built platforms without PAT.
   - `Auth-C` (`public`): Unauthenticated public or intranet read-only mirror (e.g. statutory holidays).
3. **Layered Authorized Observation**: Follow [references/browser-exploration-l0-l2.md](references/browser-exploration-l0-l2.md):
   - Start at **L0 passive** observation while the user browses list/detail/pagination views.
   - Advance to **L1 allow-listed read probes** only on L0-observed query endpoints (including HTTP `POST` read queries common in self-built platforms).
   - Keep **L2 write / unknown-side-effect** operations blocked by default; never admit them into `readOnly: true` sync manifests.
4. **Dual-Network / Air-Gapped Handoff (When Applicable)**: In isolated intranets without model access, export a zero-secret `SanitizedObservationBundle` containing only structural field schemas, pagination hints, and DOM label clues—never raw secrets, cookies, or private payloads.
5. **Evidence & Grouped Domain Questions**: Record observations, competing interpretations, applicability scopes, and counterexamples. Batch unresolved domain ambiguities into concise grouped questions covering:
   - Status/phase meanings across workflows (and verifying deployment success never equals requirement completion).
   - Date semantics (planned vs actual vs forecast, business time zone, corporate calendar).
   - Standalone todo (`work.task` with optional `requirementRef`) vs requirement-linked task, plus restricted-target privacy.
   - Multi-hop correlation clues (`Jenkins build -> GitLab branch / MR / commit SHA -> task / requirement`) and duplicate-title disambiguation (`candidate` vs `confirmed`).
6. **Handoff Package**: Emit inspection checkpoint, candidate Profile/claims/open questions, verified read-only operation candidates, and an independent verification plan for `worknerve-adapter-builder`.

## Stop Conditions & Recovery

- **Stop and report gaps** when evidence permission is missing, no safe read observation path remains, budget is exhausted, or consecutive probes yield no new disambiguating evidence.
- **Partial delivery**: Hand off only independently provable, safe capabilities; never proceed to build if no safe subset exists.
- **Session resume**: Re-hydrate from persistent trusted inspection checkpoints and current authorization—never trust chat history alone or auto-replay live requests.

## Hard Safety Boundaries

- **Auth-B cookie stays strictly local**: Browser SSO cookies remain in the user's local Credential Broker callback only. Never write cookies, tokens, or private URLs into observation bundles, artifacts, logs, or external model prompts. Expire fail-closed; never bypass MFA.
- **L2 write guard**: Block mutations and unknown side effects by default; require explicit human confirmation for any interactive test and strictly exclude them from `readOnly: true` adapter manifests.
- **No self-approval**: Inspector `CandidateReady` is never approval, installation, or runtime authorization. Human/external reviewers and trusted owner tools enforce every gate.
- **No silent fabrication**: Treat missing data, restricted targets, and unauthorized sources as `unknown` or explicit limitations—never invent parent requirements or leak existence of unauthorized records.
