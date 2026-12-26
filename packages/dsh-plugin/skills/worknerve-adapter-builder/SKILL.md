---
name: worknerve-adapter-builder
description: >-
  Assemble a zero-secret 6-layer enterprise WorkNerve adapter substrate,
  configure all 6 official public plugins or declarative enterprise portals,
  and when needed generate L2 custom read-only TypeScript/ESM Connector/Mapper
  modules against @worknerve/contracts/adapter-sdk with native inline approval.
metadata:
  worknerve-role: builder
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "3"
---

# WorkNerve Adapter Builder

Build contract-driven, zero-secret enterprise adapter packages (`@worknerve-enterprise/<org>-adapter`) by reusing the 6 official public plugins and declarative enterprise portal mode first, writing L2 custom TS/ESM modules only when declarative mapping is insufficient.

## Scope & Non-Goals

- **Use when**: Turning verified platform evidence into a 6-layer `TrustedAssetPackageManifest` (`scope: 'enterprise'`), configuring multi-instance public plugins or declarative `enterprise.<tenant>.portal` instances, writing L2 read-only `SourceConnector` / `SemanticMapper` modules, previewing read-only samples, and triggering native DSH inline approval & packaging.
- **Do not use for**: Guessing undocumented APIs without evidence, editing core/SDK schemas, asking users to paste raw secrets in chat, or self-approving artifacts.
- **Progressive disclosure**: Load [references/sdk-and-six-layers.md](references/sdk-and-six-layers.md) on demand for the full 6-plugin + declarative portal catalog, `@worknerve/contracts/adapter-sdk` candidate schemas, L2 `scopeConfig.operations` rules, and V1–V4 Holdout verification tiers.

## Conversational DSH Workshop Tool Flow

1. `worknerve_workshop_discover` — inspect SDK plugin IDs, `starterBaseTemplate`, `allowedOperations`, `customPortalConvention`, `scopeConfigHints`, and local CLI/env readiness. Probe undocumented portals via `worknerve_workshop_probe_browser` / `worknerve_workshop_probe_portal` (Auth-B cookies stay strictly local).
2. `worknerve_workshop_assemble_adapter` — validate zero-secret rules & SDK schema (`semantics[].kind`, `standards[].category`, `identityRules`, `consumptionHints`, `layers`, optional L2 `customModules` + `customModulesSource` + `holdoutCases`), compute SHA-256 digest, and pass `requestApproval: true` to pop up the **native inline approval card**.
3. `worknerve_workshop_preview_candidate` — run non-persistent read-only dry-run preview (`manifestPath`, `check()` + per-source samples, including hot-loaded L2 modules) before human approval.
4. `worknerve_workshop_build_adapter` — run independent subprocess Holdout verification and emit the native inline approval card to package & hot-install `@worknerve-enterprise/<org>-adapter` without restarting DSH.
5. `worknerve_sources_status` & `worknerve_connect_source` — check source readiness and connect personal credentials via `method: "prompt" | "browser-login" | "env" | "file"`. **NEVER ask users to paste raw tokens or cookies into chat!**
6. `worknerve_workshop_define_layer` & `worknerve_enterprise_workshop` — preview/save declarative workbench layers and run post-install read-only `status` / `check` / `sync`.

## Staged Engineering Workflow

1. **Reuse All 6 Official Public Plugins & Declarative Portal First**:
   - `public.gitlab` (`code.read`: `/api/v4` branches, commits, MRs), `public.jenkins` (`deployments.read`: **multi-instance** `jenkins-sit` / `jenkins-prod`, `username:apiToken`), `public.ical` (`calendar.read` / `calendar.subscribe`: `replace-window` RFC 5545 `DURATION` & `RRULE`), `public.github` (`requirements.read` / `code.read`: read-only `gh` CLI & GraphQL), `public.confluence` (`requirements.read` -> `work.document`), and `public.mattermost` (`tasks.read` -> `work.discussion`).
   - **Declarative Enterprise Portal (`enterprise.<tenant>.portal`)**: zero-code `scopeConfig` (`baseUrl`, `reqEndpoint`, `todoEndpoint` with `method: 'GET' | 'POST'`, `path`, `itemsPath`, `fieldMap`, `statusMap`) and `allowedOperations: ['portal.req.query', 'portal.todo.list']`.
2. **Pin `targetPlatformVersion`**: Set intranet versions (e.g. `gitlab-15.11`, `jenkins-2.387`) on each `SourceTopologyInstance` for offline prep and `check()` drift detection.
3. **Write L2 Custom TS/ESM Modules Only When Declarative Portal Is Insufficient**:
   - Implement `SourceConnector` + `SemanticMapper` against `@worknerve/contracts/adapter-sdk` (`readOnly: true`, `ReadPort`-only transport, `ADAPTER_SDK_VERSION` / `'1.0.0-draft'`), and declare `scopeConfig.operations` for custom endpoints.
4. **Populate All 6 Zero-Secret Layers (`TrustedAssetPackageManifest`)**:
   - Layer 1 (`topology`), Layer 2 (`semantics`), Layer 3 (`correlationRules`, `identityRules`), Layer 4 (`standards` incl. `git-commit`, `branch-naming`, and `calendarPolicy` precedence `enterprise-freeze > enterprise-workday > public-statutory > weekend`), Layer 5 (`authorities`, `consumptionHints`), and Layer 6 (`layers`, `fixtures`, `evidenceRefs`).
5. **Preview, Holdout Verify & Inline Human Approval**:
   - Preview via `worknerve_workshop_preview_candidate`, pass independent Holdout verification, and let the human approve the canonical SHA-256 digest on the native inline approval card.

## Custom Layer Design Guidance

1. **Scope Split (`enterprise` vs `personal`)**:
   - **`enterprise` shared layers**: Declarative `CustomLayerSpec` presets in `manifest.json` Layer 6 `layers[]`, reviewed via Git PR and activated team-wide only after human SHA-256 approval.
   - **`personal` layers**: Created directly in the everyday Workbench topbar via natural language and persisted in local SQLite (`personal-sqlite`)—no Workshop plugin, Git PR, or manifest rebuild needed.
2. **Presentation Selection Guide (`CustomLayerPresentation`)**:
   - `timeline-track`: Time-span delivery or execution tracks along the timeline (e.g., release windows, failed builds, deployment pipelines).
   - `overlay-band`: Full-height calendar or governance bands across date ranges (e.g., `enterprise-freeze` periods, statutory holidays, release cutoffs).
   - `side-feed`: Chronological collaboration and knowledge streams beside map items (e.g., `work.discussion` threads, `work.document` Wiki updates).
   - `badge-alert`: High-signal risk and blocker callouts on affected items (e.g., blocked tasks, failed deployments, unresolved correlation ambiguities).
3. **Mandatory Preview-Hit-Count Rule**:
   - Always preview via `worknerve_workshop_define_layer` (`action: 'preview'` / `mode: 'enterprise-preview'`) and show the actual matched item count (`itemCount` + sample titles) over authorized facts before saving or writing to `manifest.json` `layers[]`, so builders never ship 0-hit dead layers.

## Hard Safety Boundaries

- **NEVER self-approve or self-install**: Passing validation or computing a SHA-256 digest is never approval. Human confirmation on the native inline approval card (or external SHA-256 digest lock) is mandatory.
- **Zero secrets or cookies in chat or artifacts**: Never ask users to paste PATs, passwords, or Auth-B browser SSO cookies in chat—always trigger `worknerve_connect_source`. Never embed secrets or private URLs in manifests, L2 code, fixtures, or logs.
- **Strict `readOnly: true` & L2 write exclusion**: Exclude all mutating endpoints from adapter manifests and `OperationDeclaration[]`.
- **No contract tampering or oracle probing**: Never modify `@worknerve/contracts/adapter-sdk`, weaken gates, or probe hidden holdout oracles.
