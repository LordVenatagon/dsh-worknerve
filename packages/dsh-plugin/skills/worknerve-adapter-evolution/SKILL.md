---
name: worknerve-adapter-evolution
description: >-
  Diagnose and evolve approved enterprise WorkNerve adapters across ED-07
  feedback triage, KnowledgeGuard quarantine recovery, platform upgrades,
  topology changes, standard refreshes, and dual-network intranet rebinding or
  safe rollbacks using real DSH Workshop evolution tools.
metadata:
  worknerve-role: evolution
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "2"
---

# WorkNerve Adapter Evolution

Evolve installed enterprise adapter packages (`@worknerve-enterprise/<org>-adapter`) using real DSH Workshop tools, lineage-scoped minimal diffs (`mapping-correction` vs `standard-refresh`), `STRUCTURE.md` J02-A `KnowledgeGuard` verification gates, dual-network intranet rebinding, and safe rollback checks.

## Scope & Non-Goals

- **Use when**: Inspecting open `ED-07` semantic/mapping/correlation feedback items and `KnowledgeGuard` quarantines, handling platform upgrades or field drift, adding/removing platform instances, refreshing enterprise standards/calendars, rebinding external drafts to intranet hosts, or validating rollbacks.
- **Do not use for**: Rebuilding an adapter from scratch for a local diff, mutating personal `PER-002` preferences, auto-closing `KnowledgeGuard` quarantines on install without post-upgrade sync verification, or self-approving updates.
- **Progressive disclosure**: Load [references/updates-and-dual-network.md](references/updates-and-dual-network.md) on demand for exact `worknerve_workshop_evolve` action payloads, the 4 update workflows, J02-A quarantine lifecycle, dual-network rebinding, and safe rollback invariants.

## DSH Native Workshop Evolution Tools

Always use real DSH tools—never ask users or scripts to invoke unexposed internal TypeScript functions directly:

1. **`worknerve_workshop_evolve`** — primary evolution & governance tool supporting 5 actions:
   - `list-open-feedback`: inspect open `ED-07` enterprise feedback records (`enterprise-semantic-error`, `mapping-drift`, `correlation-error`) from `feedback_triage` plus active and `pending-verification` `KnowledgeGuard` quarantines.
   - `plan-update`: compare a candidate manifest against the installed enterprise manifest (breaking / minor / patch impact: `mapping-correction` vs `standard-refresh` vs `no-change`, `affectedGroups`, `addedInstances`, `removedInstances`, `preservedInstances`).
   - `rebind-intranet`: remap external/internet template URLs, `allowedHosts`, `scopeConfig`, and `targetPlatformVersion` to intranet endpoints without losing Layer 2–6 rules (produces a new SHA-256 digest).
   - `validate-rollback`: inspect archived manifests in SQLite and verify whether a target SHA-256 digest is safe for rollback (rejecting tampered, revoked, or `known-bad` digests).
   - `recover-quarantine`: explicitly verify & resolve a `KnowledgeGuard` quarantine (`groupKey`) **only after** post-upgrade sync/replay confirms clean non-error data.
2. **Shipping Evolved Candidates**:
   - `worknerve_workshop_assemble_adapter` (`requestApproval: true`) — assemble evolved manifest & emit native DSH inline approval card.
   - `worknerve_workshop_preview_candidate` — run non-persistent dry-run preview against real read-only samples before approval.
   - `worknerve_workshop_build_adapter` — run independent zero-env subprocess Holdout verification & package upgraded `@worknerve-enterprise/<org>-adapter`.
   - `worknerve_sources_status` — inspect per-source health and delta onboarding checklist after topology changes.

## Triage & The Four Supported Update Workflows

Classify incoming feedback first (normal business sync vs upstream source error vs personal `PER-002` rule vs enterprise `ED-07` defect), then run the matching workflow:

1. **Type 1 — Platform Upgrade / Field or Semantic Drift (`mapping-correction` + `KnowledgeGuard`)**:
   - Call `worknerve_workshop_evolve` (`list-open-feedback`, then `plan-update`) to pinpoint affected `groupKey` slices while leaving unaffected groups untouched.
   - Preview (`worknerve_workshop_preview_candidate`) and verify via Holdout replay (`worknerve_workshop_build_adapter`) asserting zero fabricated business events.
   - **J02-A Quarantine Closure Rule (`STRUCTURE.md` J02-A)**: Installing the approved upgrade moves matching quarantines only to `pending-verification`—it **never** auto-closes repair! Call `recover-quarantine` only after post-upgrade sync/replay confirms clean data for that `groupKey`.
2. **Type 2 — Incremental Instance Topology Add / Remove**:
   - Add/remove only target `SourceTopologyInstance` entries and verify `plan-update` reports exact `addedInstances`, `removedInstances`, and `preservedInstances` so **existing cursors, checkpoints, and local personal credentials of untouched instances are never wiped or reset**.
3. **Type 3 — Enterprise Standards / Calendar Policy Refresh (`standard-refresh`)**:
   - When edits touch strictly `standards`, `calendarPolicy`, `consumptionHints`, or `layers`, confirm `plan-update` returns `standard-refresh` (`requiresKnowledgeGuard: false`, `refreshRegistryOnly: true`) for **zero business-fact quarantine** after human inline approval.
4. **Type 4 — Dual-Network Offline Upgrade & Safe Rollback**:
   - Rebind external drafts inside the intranet via `worknerve_workshop_evolve` (`action: "rebind-intranet"`), re-verify on intranet endpoints, and obtain fresh human SHA-256 digest approval.
   - Before rolling back, verify the target archived digest via `worknerve_workshop_evolve` (`action: "validate-rollback"`).

## Hard Safety Boundaries

- **NEVER self-approve or self-activate**: Every evolved or intranet-rebound manifest requires human confirmation via the native DSH inline approval card (or external SHA-256 digest lock).
- **Enforce `STRUCTURE.md` J02-A on `KnowledgeGuard`**: Package installation alone never clears a quarantine (`pending-verification` only); verify post-upgrade sync/replay before calling `recover-quarantine`, and preserve `unknown` where historical evidence is absent.
- **Safe rollback invariant**: Rollback must **never** restore revoked authorization data (`accessEpoch` / `generation` fences) or resurrect `known-bad` semantic interpretations.
- **Zero secret/cookie leakage across networks**: Auth-B browser SSO cookies, Auth-A tokens, and private intranet payloads never enter offline upgrade bundles, chat text, or shared manifests.
