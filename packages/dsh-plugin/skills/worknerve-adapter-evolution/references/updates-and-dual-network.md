# Four Evolution Update Workflows, Dual-Network Offline Upgrades & Safe Rollback

Detailed operating reference for `worknerve-adapter-evolution` (ADR-0005 §2.5 & DD-08 §2.3).

## 1. Evolution Triage Matrix (`classifyAssetRevision` / `planWorkshopUpdate`)

| Update Scenario | Changed Manifest Sections | Classification | `KnowledgeGuard`? | Untouched Instance Cursors & Credentials |
| --- | --- | --- | --- | --- |
| 1. Platform upgrade / field or semantic drift | `plugins`, `semantics`, `correlationRules`, `identityRules`, `authorities` | `mapping-correction` | **Yes** (`requiresKnowledgeGuard: true`, scoped to `affectedGroups`) | Preserved |
| 2. Incremental instance topology add/remove | `topology` (added/removed instances) | `mapping-correction` (topology delta) | Scoped to changed topology only | **Strictly preserved** for all `preservedInstances` |
| 3. Enterprise standards / calendar policy refresh | Strictly `standards`, `calendarPolicy`, `consumptionHints` | `standard-refresh` | **No** (`requiresKnowledgeGuard: false`, `refreshRegistryOnly: true`, zero fact quarantine) | Preserved |
| 4. Dual-network offline upgrade & rollback | External draft -> intranet rebind or rollback to prior approved digest | Per diff / rollback safety check | Enforced when interpretation changes; rollback rejects known-bad/revoked digests | Preserved (revoked grants remain revoked) |

## 2. Detailed Procedures by Update Type

### Type 1 — Platform Upgrade & Field / Semantic Drift (`mapping-correction`)
1. Collect trusted inputs: `FeedbackCase`, pinned previous manifest + digest, `check()` version/limitation report, and rule/semantic/group lineage.
2. Identify the minimal affected `groupKey` set. If evidence is insufficient, expand conservatively within already-approved capabilities—never expand permissions.
3. Define independent replay expectations **before** editing code/rules:
   - Previously proven unaffected groups remain identical.
   - Affected groups correct cleanly under the new rule/compatibility logic.
   - Unknown or evidence-lacking records stay `unknown`.
   - Knowledge correction produces **zero fabricated business events** (real business changes such as a schedule shift still require independent before/after source evidence).
4. Produce the minimal diff, updated fixtures, and candidate manifest; submit to independent validation (ED04) and external SHA-256 digest approval (ED06).
5. Close the evolution case only after `KnowledgeGuard` correction and actual recovery receipts succeed—a green build or single-user upgrade is not closure.

### Type 2 — Incremental Instance Topology Add / Remove
1. Edit only the target `SourceTopologyInstance` entries (for example, adding `jenkins-pay` as a 3rd Jenkins instance, adding an enterprise freeze calendar, or retiring a decommissioned instance).
2. Pin `targetPlatformVersion`, `authMode`, `allowedHosts`, `allowedOperations`, and non-secret `scopeConfig` on any new instance.
3. Verify the update plan reports exact `addedInstances`, `removedInstances`, and `preservedInstances`.
4. Confirm untouched instances keep their existing local sync cursors, checkpoints, and local Credential Broker bindings without reset or re-login.
5. Re-validate zero secrets, run `check()` on the new instance, obtain external SHA-256 digest approval, and surface only the delta in the member onboarding/upgrade checklist.

### Type 3 — Enterprise Standards & Calendar Policy Refresh (`standard-refresh`)
1. Use this fast path only when edits touch Layer 4/5 non-interpretive assets:
   - `standards` (Git commit conventions, branch/MR policies, release windows, documentation links)
   - `calendarPolicy` (business time zone, `freezeBlocksRelease`, precedence order such as `enterprise-freeze > enterprise-workday > public-statutory > weekend`)
   - `consumptionHints` (pure-data workbench/Agent terminology hints)
2. Verify `classifyAssetRevision` returns `impact: 'standard-refresh'`, `requiresKnowledgeGuard: false`, `refreshRegistryOnly: true`, and `affectedGroups: []`.
3. Obtain human review and external SHA-256 digest lock, then refresh Trusted Asset Registry projections directly with **zero business-fact quarantine** and zero history replay.

### Type 4 — Dual-Network Offline Upgrade, Intranet Rebinding & Safe Rollback

#### A. External-Network Prep -> Intranet Handoff
1. **External network (offline prep)**:
   - Assemble the self-contained base, public plugins, and candidate upgrade draft using declared `targetPlatformVersion` values (and, if needed for self-built platforms, a zero-secret `SanitizedObservationBundle` exported from the air-gapped intranet).
   - Run offline mock verification and zero-secret validation (`findForbiddenSecretPath`).
2. **Intranet handoff & rebinding**:
   - Transfer the zero-secret draft into the intranet and rebind real intranet `allowedHosts`, `scopeConfig`, and `targetPlatformVersion` via `rebindSubstrateForIntranet`.
   - Rebinding **always produces a new SHA-256 digest**, invalidating any external draft digest.
   - Run real intranet `check()` version/field probes and holdout verification, then obtain external intranet review and digest lock before distributing to members.
3. **Member onboarding & upgrade checklist**:
   - Drive onboarding strictly from the installed enterprise manifest (`buildMemberOnboardingChecklist`): prompt only for declared sources (`Auth-A` token, `Auth-B` local browser SSO login, `Auth-C` auto-ready, or local `gh` CLI availability check).
   - Never scan unrelated local software, never copy personal Auth-B cookies or private calendar URLs into the shared package.

#### B. Safe Rollback Rules
When an upgrade fails during rollout or reveals a regression:
1. Validate the rollback target digest against prior approval history **and** the revoked / known-bad digest set (`validateSafeRollback`).
2. **Reject** any rollback target that is unknown, tampered, revoked, or marked known-bad—rollback must **never resurrect known-bad semantic interpretations**.
3. **Preserve revocation fences**: Rollback operates on the asset manifest version only and must **never restore revoked authorization grants**, bypass `accessEpoch` / `generation` checks, or expose data from revoked sources.
4. Keep unaffected instance cursors intact and retain `unknown` wherever original source evidence is missing; never backdate or fabricate historical business events during recovery.
