# Workshop Evolution Tool Actions, J02-A Quarantine Lifecycle, Dual-Network Rebinding & Safe Rollback

Detailed operating reference for `worknerve-adapter-evolution` (ADR-0005 §2.5, §6.7, `STRUCTURE.md` J02-A, DD-08 §2.3).

## 1. Real DSH Tool Mapping (`worknerve_workshop_evolve` + Build Loop)

Never instruct users or agents to call unexposed internal TypeScript functions directly. Always invoke the registered DSH tools below (internal core delegates noted purely for architectural traceability):

| DSH Tool & Action | Purpose & Key Arguments | Core Backing & Safety Guarantee |
| --- | --- | --- |
| `worknerve_workshop_evolve` (`action: "list-open-feedback"`) | Inspect open `ED-07` feedback items (`enterprise-semantic-error`, `mapping-drift`, `correlation-error`) in `feedback_triage` and active / `pending-verification` `KnowledgeGuard` quarantines (`includeResolved?`). | Reads sanitized SQLite triage & quarantine state; zero secrets or revoked subject PII exposed. |
| `worknerve_workshop_evolve` (`action: "plan-update"`) | Compare candidate manifest (`manifestPath` or `manifest`) against installed enterprise baseline. | Backed by `planWorkshopUpdate` / `classifyAssetRevision`: classifies breaking/minor/patch delta into `mapping-correction`, `standard-refresh`, or `no-change` with exact `affectedGroups`, `addedInstances`, `removedInstances`, `preservedInstances`. |
| `worknerve_workshop_evolve` (`action: "rebind-intranet"`) | Remap external/internet template `allowedHosts`, `baseUrl` / `scopeConfig`, and `targetPlatformVersion` via `overrides: { packageVersion?, instances, evidenceRefs?, calendarPolicy? }` (`manifestPath?` / `manifest?`, `outputName?`) without losing Layer 2–6 rules. | Backed by `rebindSubstrateForIntranet`: always emits a **new SHA-256 digest** requiring intranet `check()`, Holdout verification, and fresh human approval. |
| `worknerve_workshop_evolve` (`action: "validate-rollback"`) | Inspect archived manifests in SQLite (`asset_manifest_archive` / `asset_history`) and verify `targetDigest` safety. | Backed by `validateSafeRollback`: rejects unknown, tampered, revoked, or `known-bad` digests while preserving `accessEpoch` / `generation` revocation fences. |
| `worknerve_workshop_evolve` (`action: "recover-quarantine"`) | Verify and resolve a `KnowledgeGuard` quarantine (`groupKey`, optional `note`) after post-upgrade sync/replay succeeds. | Enforces `STRUCTURE.md` **J02-A**: requires clean post-upgrade verification before transitioning `pending-verification` -> `resolved`. |
| `worknerve_workshop_preview_candidate` | Non-persistent read-only dry-run (`manifestPath`) on real authorized samples (including hot-loaded L2 custom modules). | Previews mapped candidates before human approval without mutating installed state. |
| `worknerve_workshop_assemble_adapter` / `worknerve_workshop_build_adapter` | Assemble candidate, run independent zero-env subprocess Holdout verification, and trigger native DSH inline approval (`requestApproval: true`). | Packages `@worknerve-enterprise/<org>-adapter` and hot-registers verified plugins only after explicit human approval. |
| `worknerve_sources_status` | Read post-upgrade source readiness and member delta checklist. | Backed by `buildMemberOnboardingChecklist`; untouched `preservedInstances` retain local cursors and credentials without reset. |

## 2. Evolution Triage Matrix

| Update Scenario | Changed Manifest Sections | Classification | `KnowledgeGuard` Behavior (`STRUCTURE.md` J02-A) | Untouched Instance Cursors & Credentials |
| --- | --- | --- | --- | --- |
| 1. Platform upgrade / field or semantic drift | `plugins`, `customModules`, `semantics`, `correlationRules`, `identityRules`, `authorities` | `mapping-correction` | **Yes** (`requiresKnowledgeGuard: true`, scoped to `affectedGroups`; install -> `pending-verification` -> post-sync `recover-quarantine`) | Preserved |
| 2. Incremental instance topology add/remove | `topology` (`addedInstances` / `removedInstances`) | `mapping-correction` (topology delta) | Scoped to changed topology only | **Strictly preserved** for all `preservedInstances` without reset or re-login |
| 3. Enterprise standards / calendar / layer refresh | Strictly `standards`, `calendarPolicy`, `consumptionHints`, `layers` | `standard-refresh` | **No** (`requiresKnowledgeGuard: false`, `refreshRegistryOnly: true`, **zero business-fact quarantine**) | Preserved |
| 4. Dual-network offline upgrade & rollback | External draft -> `rebind-intranet` or `validate-rollback` | Per diff / rollback check | Enforced when interpretation changes; rollback rejects `known-bad` / revoked digests | Preserved (revoked grants remain revoked) |

## 3. Step-by-Step Procedures by Update Type

### Type 1 — Platform Upgrade & `ED-07` Semantic / Mapping Drift (`mapping-correction`)
1. Call `worknerve_workshop_evolve` with `action: "list-open-feedback"` to inspect open `ED-07` triage records, affected `groupKey` values, and active `KnowledgeGuard` quarantines.
2. Author the minimal rule or L2 compatibility diff for the affected `groupKey` without widening permissions or touching proven unaffected groups.
3. Run `worknerve_workshop_evolve` (`action: "plan-update"`) to confirm `impact: "mapping-correction"` and verify `affectedGroups` matches only the intended slice.
4. Dry-run with `worknerve_workshop_preview_candidate` and run Holdout positive + counterexample replay via `worknerve_workshop_build_adapter` (or `worknerve_workshop_assemble_adapter` with `requestApproval: true`), ensuring:
   - Unaffected groups stay bit-for-bit stable.
   - Ambiguous or missing upstream data stays `unknown` (zero fabricated business events or backdated schedule changes).
5. **Post-Approval J02-A Recovery (`STRUCTURE.md` J02-A)**:
   - When the human approves and installs the upgraded package, matching quarantines move to `pending-verification`—install **never** auto-closes repair.
   - Trigger or confirm a clean post-upgrade sync/replay for the affected source/group, then call `worknerve_workshop_evolve` (`action: "recover-quarantine"`, `groupKey`) to close the quarantine and resolve linked `ED-07` triage items.

### Type 2 — Incremental Instance Topology Add / Remove
1. Edit only the target `SourceTopologyInstance` entries (e.g., adding a 3rd Jenkins instance, adding an enterprise freeze calendar, or retiring an old portal).
2. Run `worknerve_workshop_evolve` (`action: "plan-update"`) and verify `addedInstances`, `removedInstances`, and `preservedInstances`.
3. Confirm all `preservedInstances` retain their existing SQLite sync cursors, checkpoints, and local Credential Broker tokens/Auth-B cookies without reset.
4. Preview (`worknerve_workshop_preview_candidate`), obtain inline human approval (`requestApproval: true`), and call `worknerve_sources_status` so members only connect newly added sources via `worknerve_connect_source`.

### Type 3 — Enterprise Standards, Calendar Policy & Layer Refresh (`standard-refresh`)
1. Restrict edits to Layer 4/5/6 non-interpretive sections (`standards`, `calendarPolicy`, `consumptionHints`, `layers`).
2. Confirm `worknerve_workshop_evolve` (`action: "plan-update"`) reports `impact: "standard-refresh"`, `requiresKnowledgeGuard: false`, and `refreshRegistryOnly: true`.
3. Trigger inline human SHA-256 digest approval via `worknerve_workshop_assemble_adapter` (`requestApproval: true`) to refresh Trusted Asset Registry projections with **zero business-fact quarantine**.

### Type 4 — Dual-Network Intranet Rebinding & Safe Rollback
1. **External-Network Draft -> Intranet Rebinding**:
   - Prepare the zero-secret upgrade draft externally against declared `targetPlatformVersion` (and optional `SanitizedObservationBundle`).
   - Inside the intranet, call `worknerve_workshop_evolve` (`action: "rebind-intranet"`) to remap template hosts/URLs to real intranet `allowedHosts` and `scopeConfig` without losing correlation, semantic, or standard rules.
   - Because rebinding produces a **new SHA-256 digest**, run `worknerve_workshop_preview_candidate` and `worknerve_workshop_build_adapter` inside the intranet and obtain fresh human inline approval.
2. **Safe Rollback Verification**:
   - Call `worknerve_workshop_evolve` (`action: "validate-rollback"`, `targetDigest`) against SQLite archived manifests before rolling back.
   - Reject any target digest that is tampered, revoked, or marked `known-bad` (`known_bad_digests`).
   - Rollback switches only the active enterprise asset manifest—it **never** restores revoked subject grants (`accessEpoch` / `generation` fences) or resurrects known-bad semantic interpretations.
