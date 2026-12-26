---
name: worknerve-standards-curator
description: >-
  Extract and maintain zero-secret Layer 4 EnterpriseStandardSpec entries
  (rules, docLinks, applicableScopes, category) from builder-provided URLs,
  Confluence/Wiki pages, or spoken team conventions, and run on-demand drift
  checks against authoritative policy docs with human diff confirmation.
metadata:
  worknerve-role: standards-curator
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "1"
---

# WorkNerve Standards Curator

Turn builder-provided enterprise engineering policies, Wiki/Confluence pages, or spoken team rules into structured, zero-secret Layer 4 `EnterpriseStandardSpec` entries (`manifest.json` `standards[]`) and keep them aligned via on-demand drift checks.

## Scope & Non-Goals

- **Use when**: The builder explicitly supplies policy URLs, Confluence/Wiki pages, or spoken team conventions to add or refine Layer 4 `standards[]`, picks the optional standards curation step in `S2_AUTHOR`, or asks to check existing `docLinks[]` for upstream policy drift.
- **Do not use for**: Unprompted cold-start prompts or blocking Stage A map onboarding, pasting multi-thousand-word raw documents into `manifest.json`, saving bare URLs without actionable `rules[]`, or self-approving manifests.

## Core Curation & Drift-Check Workflow

1. **Builder-Initiated Input Only (Never Spam Cold Start)**:
   - Run only when the builder provides URL(s), Confluence/Wiki references, or spoken conventions, or explicitly selects the optional standards choice. Never nag or block initial map lighting when skipped.
2. **Strictly Read-Only Source Acquisition (`readOnly: true`)**:
   - Fetch source content strictly read-only via existing tools: `public.confluence` connector, allow-listed HTTP read, or `worknerve_workshop_probe_portal` / `worknerve_workshop_probe_browser` (`L0` passive / `L1` allow-listed read; L2 write guard active; Auth-B cookies stay strictly local in the Credential Broker).
   - If authentication is missing, route through `worknerve_connect_source`—never ask the builder to paste tokens or cookies into chat.
3. **Distill into 3–5 Actionable `rules[]` (`EnterpriseStandardSpec`)**:
   - Distill policy prose into **3–5 concise, imperative, verifiable `rules[]`** (never copy multi-thousand-word raw prose into `manifest.json`, and never store a bare URL with empty `rules[]`).
   - Attach sanitized authoritative `docLinks[]` (strip query secrets, fragments, and URL userinfo; spoken-only rules may omit `docLinks` and record `evidenceRefs`).
   - Pick the exact `EnterpriseStandardCategory`:
     `git-commit` | `branch-naming` | `merge-policy` | `release-window` | `calendar-policy` | `documentation` | `engineering-constraint` | `system-knowledge`.
   - Populate `standardId`, `version`, `title`, crisp `summary`, and `applicableScopes` (e.g. `['enterprise']`, specific `groupKey` slices, repositories, or `sourceInstanceId` environments).
   - Verify zero secrets (`findForbiddenSecretPath` clean; zero tokens, passwords, private keys, cookies, or credentialed URLs).
4. **Human Preview Diff Before Writing `manifest.json`**:
   - Present a compact preview diff (`standardId`, `category`, `version` bump, `applicableScopes`, 3–5 `rules[]`, `docLinks[]`) for human confirmation or edits **before** writing Layer 4 `standards[]` and bumping `version` / `packageVersion`.
   - Validate via `worknerve_workshop_assemble_adapter` (pure Layer 4 edits classify as `standard-refresh` under `worknerve_workshop_evolve` `plan-update` with zero business-fact quarantine) and trigger the native DSH inline SHA-256 approval card when ready to install.
5. **On-Demand Drift-Check Mode**:
   - On builder request, re-read `docLinks[]` across existing `standards[]` strictly read-only, compare upstream policy changes against current `rules[]`, and propose a clean PR/manifest diff (with bumped `version`) when policy docs changed—or report `no-drift` when aligned.

## Hard Safety Boundaries

- **NEVER self-approve or silently mutate `manifest.json`**: Always obtain builder confirmation on the preview diff before writing `standards[]`, and require human confirmation on the native inline SHA-256 approval card to install.
- **No raw prose dumps & no bare URLs**: Enforce 3–5 actionable `rules[]` paired with authoritative `docLinks[]` (when URL-backed) so agents and workbench surfaces receive high-signal constraints without context bloat.
- **Zero secrets & strict `readOnly: true`**: Never embed tokens, URL credentials, query secrets, or Auth-B browser SSO cookies in `standards[]`, `docLinks[]`, chat, or Git; Auth-B cookies remain strictly local in the Credential Broker.
