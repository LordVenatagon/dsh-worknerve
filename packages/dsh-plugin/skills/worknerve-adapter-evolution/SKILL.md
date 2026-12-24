---
name: worknerve-adapter-evolution
description: >-
  Diagnose and evolve approved enterprise WorkNerve adapters across platform
  upgrades, incremental instance topology changes, enterprise standard/calendar
  refreshes, and dual-network offline upgrades or safe rollbacks. Use for
  controlled post-onboarding maintenance—never for routine queries or
  self-approving updates.
metadata:
  worknerve-role: evolution
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "1"
---

# WorkNerve Adapter Evolution

Evolve installed enterprise adapter substrates using lineage-scoped minimal diffs, strict evolution triage (`mapping-correction` vs `standard-refresh`), dual-network offline handoffs, and safe rollback rules.

## Scope & Non-Goals

- **Use when**: Investigating reported semantic/mapping errors, handling platform upgrades or field drift, adding/removing platform instances, refreshing enterprise standards or calendars, or preparing dual-network offline upgrades and rollbacks.
- **Do not use for**: Rebuilding the entire enterprise adapter from scratch for a localized fix, altering personal preferences, bypassing `KnowledgeGuard`, or self-approving/installing updates.
- **Progressive disclosure**: Load [references/updates-and-dual-network.md](references/updates-and-dual-network.md) on demand for the 4 update workflows, dual-network rebinding, member onboarding/upgrade checklists, and safe rollback verification.

## Triage First (Before Editing Any Rule)

Classify the incoming feedback or drift before choosing an engineering action:

1. **Normal business data change** -> Runtime sync (no adapter revision).
2. **Upstream source fact error** -> Source system owner (do not patch around bad upstream facts in rules).
3. **Personal preference/focus issue** -> Personal policy owner.
4. **Adapter/substrate change** -> Route to the exact update type below; escalate breaking identity, authority, compatibility, or permission changes to ADR & explicit user authorization.

## The Four Supported Update Workflows

1. **Type 1 — Platform Upgrade / Field or Semantic Drift (`mapping-correction` + `KnowledgeGuard`)**:
   - Inspect `check()` version/limitation diffs and rule/group lineage to pinpoint affected `groupKey` slices.
   - Preserve proven unaffected groups; isolate only affected groups through `KnowledgeGuard` (`requiresKnowledgeGuard: true`).
   - Author minimal compatibility/mapping diff + holdout replay asserting zero fabricated business events; close only after independent validation, external digest approval, and correction recovery receipt.
2. **Type 2 — Incremental Instance Topology Add / Remove**:
   - Add or remove a `SourceTopologyInstance` (e.g., adding a 3rd Jenkins instance or new corporate freeze calendar) and re-sign the manifest digest.
   - Verify `addedInstances`, `removedInstances`, and `preservedInstances` so **existing cursors, checkpoints, and local personal credentials of untouched instances are never wiped or reset**.
3. **Type 3 — Enterprise Standards / Calendar Policy Refresh (`standard-refresh`)**:
   - For changes strictly limited to Layer 4/5 non-interpretive assets (`standards`, `calendarPolicy`, `consumptionHints`), confirm classification as `standard-refresh` (`requiresKnowledgeGuard: false`, `refreshRegistryOnly: true`).
   - After human review and external SHA-256 digest lock, refresh Trusted Asset Registry projections directly with **zero business-fact quarantine**.
4. **Type 4 — Dual-Network Offline Upgrade & Safe Rollback**:
   - Prepare offline upgrade drafts externally using declared `targetPlatformVersion` (and sanitized observation bundles when intranet is air-gapped), then rebind real intranet `allowedHosts` / `scopeConfig` inside the intranet—which yields a **new SHA-256 digest** requiring fresh intranet `check()`, holdout verification, and external approval.
   - On upgrade failure, roll back only to a previously approved digest that is **not** revoked or marked known-bad (see [references/updates-and-dual-network.md](references/updates-and-dual-network.md)).

## Hard Safety Boundaries

- **NEVER self-approve or self-activate**: Every updated or rebound manifest requires external human review and external SHA-256 digest locking.
- **Safe rollback invariant**: Rollback must **never** restore revoked authorization data (`accessEpoch` / `generation` fences) or resurrect known-bad semantic interpretations.
- **Never bypass `KnowledgeGuard` or fabricate history**: Agent never mutates guard state directly; when effective time or original evidence is missing, fix only currently provable facts and preserve `unknown`.
- **Zero secret/cookie leakage across networks**: Auth-B browser SSO cookies, Auth-A tokens, and private intranet payloads never enter external offline upgrade bundles or shared manifests.
