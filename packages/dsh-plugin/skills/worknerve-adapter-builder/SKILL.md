---
name: worknerve-adapter-builder
description: >-
  Assemble a zero-secret 6-layer enterprise WorkNerve adapter substrate and,
  when needed, generate custom read-only TypeScript Connector/Mapper code
  against @worknerve/contracts/adapter-sdk from reviewed inspector evidence.
  Use for approved adapter engineering builds—never for routine business
  queries, daily sync, or self-approving artifacts.
metadata:
  worknerve-role: builder
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "1"
---

# WorkNerve Adapter Builder

Build contract-driven, zero-secret enterprise adapter substrates by reusing official public plugins first and generating minimal custom TypeScript only for undocumented self-built platforms.

## Scope & Non-Goals

- **Use when**: Turning verified `worknerve-platform-inspector` evidence into a 6-layer `TrustedAssetPackageManifest` (`scope: 'enterprise'`), configuring multi-instance public plugins, or writing a custom read-only `SourceConnector` / `SemanticMapper`.
- **Do not use for**: Guessing undocumented APIs without inspector evidence, editing core/SDK schemas, running daily sync, or approving/activating artifacts.
- **Progressive disclosure**: Load [references/sdk-and-six-layers.md](references/sdk-and-six-layers.md) on demand for public plugin catalogs, `@worknerve/contracts/adapter-sdk` contracts, the 6-layer zero-secret schema, and holdout verification tiers.

## DSH Native Workshop Tools

When running inside DSH Workshop, use this compact 3-step tool loop:
1. `worknerve_workshop_discover` — get exact SDK plugin IDs, `allowedOperations`, and schema vocabulary (never guess).
2. `worknerve_workshop_probe_portal` — capture zero-secret structural & semantic clues from self-built portals.
3. `worknerve_workshop_assemble_adapter` — validate, compute canonical SHA-256 digest, and write `candidate-unapproved` `manifest.json` + `digest.sha256` (including optional Layer 6 enterprise `layers[]` presets) for external review (never self-approve).
4. `worknerve_workshop_define_layer` — author, validate, preview, or save declarative custom workbench layers (`personal-save` to subject-isolated SQLite, or `enterprise-preview` for manifest inclusion).
5. `worknerve_enterprise_workshop` — read-only post-install `check`, `sync`, `todo`, `layers`, `standards`, and `status`.

## Prerequisites

1. Verify approved build inputs: inspector Profile/claims, resolved domain questions, target capabilities, and pinned SDK version (`1.0.0-draft`).
2. If blocking API or semantic evidence is missing, stop and route back to `worknerve-platform-inspector`—never invent endpoints or meanings.
3. Build a capability dependency closure matrix (`goal -> capability -> operationKey -> plugin/connector -> semanticRef/ruleId -> standard candidate -> verification fixture`).

## Staged Workflow

1. **Reuse Official Public Plugins First**:
   - `public.gitlab` (`code.read`, REST `/api/v4`, `token`)
   - `public.jenkins` (`deployments.read`, multi-instance—bind N isolated `SourceTopologyInstance` entries such as `jenkins-sit` / `jenkins-prod`, `token`)
   - `public.ical` (`calendar.read` / `calendar.subscribe`, `replace-window`, `public` or `token`)
   - `public.github` (`requirements.read` / `code.read`, local `gh` CLI read-only check, `token`)
2. **Declare `targetPlatformVersion`**: Pin expected intranet versions on each `SourceTopologyInstance` (e.g. `gitlab-15.11`, `jenkins-2.387`, `jenkins-2.440`) so external-network prep selects compatible strategies and intranet `check()` detects drift cleanly.
3. **Generate Custom TS Connector/Mapper Only for Self-Built Platforms**:
   - Implement `SourceConnector` + `SemanticMapper` strictly against `@worknerve/contracts/adapter-sdk` (see [references/sdk-and-six-layers.md](references/sdk-and-six-layers.md)).
   - Enforce `readOnly: true`; route all reads through the injected narrow `ReadPort` (supports HTTP `POST` read queries). Never import credentials, raw network clients, or SQLite.
   - Emit normalized candidates (`RequirementCandidate`, `TaskCandidate` with optional `requirementRef` for standalone todos, `CodeActivityCandidate`, `DeliveryRecordCandidate`, `CalendarCandidate`) plus raw `LinkHint` clues. Never hardcode enterprise regexes into Core or public plugins.
4. **Assemble the 6-Layer Zero-Secret Enterprise Substrate**:
   - Populate Layers 1–6 in `TrustedAssetPackageManifest` (`formatVersion: '1'`, `scope: 'enterprise'`), including Layer 4 enterprise standards (Git commit/branch/MR conventions, release windows, `calendarPolicy` precedence) and Layer 5 authority boundaries.
   - Exclude all 4 personal/runtime categories (personal credentials/cookies/private calendar URLs, personal focus/preferences, local cursors/caches/facts, and single-system `scope: 'system'` assets).
5. **Run Validation & Holdout Verification**:
   - Validate with `validatePluginManifest`, `validateAssetPackageManifest`, and `findForbiddenSecretPath`.
   - Submit the exact candidate ref to independent holdout verification (V1–V4 + hard security gates) and compute the deterministic SHA-256 manifest digest.
   - Fix failures at their owning layer (V1 contract, V2 schema, V3 semantic evidence, V4 consumption/auth) while preserving `unknown` for unproven cases.
6. **Return Review Handoff**: Output candidate summary, exact manifest digest, verified vs unsupported capabilities, known limitations, and independent verification report for external human review.

## Hard Safety Boundaries

- **NEVER self-approve or self-install**: Computing a manifest digest or passing build checks is not approval. External human review and external SHA-256 digest locking are mandatory before installation or activation.
- **Zero secrets or cookies**: Never embed PATs, passwords, Auth-B browser SSO cookies, `PRIVATE-TOKEN` values, or token-bearing private calendar URLs anywhere in manifests, code, fixtures, or logs.
- **Strict `readOnly: true` & L2 write exclusion**: Never declare mutating endpoints in adapter manifests; keep all writes out of sync connectors.
- **No contract tampering or oracle probing**: Never modify `@worknerve/contracts/adapter-sdk`, weaken assertions, or loop to probe hidden holdout oracles. Escalate shared kernel gaps through governance.
