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
  worknerve-asset-revision: "5"
---

# WorkNerve Adapter Builder

Build contract-driven, zero-secret enterprise adapter packages (`@worknerve-enterprise/<org>-adapter`) by reusing the 6 official public plugins and declarative enterprise portal mode first, writing L2 custom TS/ESM modules only when declarative mapping is insufficient.

## Scope & Non-Goals

- **Use when**: Turning verified evidence into a 6-layer `TrustedAssetPackageManifest` (`scope: 'enterprise'`), configuring multi-instance public plugins or declarative `enterprise.<tenant>.portal`, authoring L2 read-only `SourceConnector` / `SemanticMapper` modules, previewing read-only samples, and triggering native inline approval & packaging.
- **Do not use for**: Guessing undocumented APIs, editing core/SDK schemas, grepping host bundles, pasting raw secrets in chat, or self-approving artifacts.
- **Progressive disclosure**: Load [references/sdk-and-six-layers.md](references/sdk-and-six-layers.md) for **exact copy-ready JSON `scopeConfig` & `allowedOperations` schemas** for declarative portals and all 6 public plugins, `@worknerve/contracts/adapter-sdk` candidate shapes, L2 `scopeConfig.operations`, and V1–V4 Holdout verification tiers.

## Conversational DSH Workshop Tool Flow

1. `worknerve_workshop_discover` — inspect SDK plugin IDs, `starterBaseTemplate`, `allowedOperations`, and `scopeConfigHints`. Probe sources via `worknerve_workshop_probe_source` / `worknerve_workshop_probe_portal` / `worknerve_workshop_request_probe_credential` (Auth-B cookies stay strictly local).
2. `worknerve_workshop_assemble_adapter` — validate zero-secret rules & SDK schema (`semantics[].kind`, `standards[].category`, `identityRules`, `consumptionHints`, `layers`, optional L2 `customModules` + `customModulesSource` + `holdoutCases`), compute SHA-256 digest, and pass `requestApproval: true` for the **native inline approval card**.
3. `worknerve_workshop_preview_candidate` — run non-persistent read-only dry-run preview (`manifestPath`, `check()` + per-source samples, including hot-loaded L2 modules) before human approval.
4. `worknerve_workshop_build_adapter` — run independent subprocess Holdout verification and pop the native inline approval card to package & hot-install `@worknerve-enterprise/<org>-adapter` without restarting DSH.
5. `worknerve_sources_status` & `worknerve_connect_source` — **ONLY AFTER human approval + hot-install completes (Stage B)**! Connect personal credentials via `method: "prompt" | "browser-login" | "env" | "file"`. **NEVER call `worknerve_connect_source` before approval & install completes!**
6. `worknerve_workshop_define_layer` & `worknerve_enterprise_workshop` — preview/save declarative workbench layers and run post-install read-only `status` / `check` / `sync`.

## Staged Engineering Workflow

1. **Reuse All 6 Official Public Plugins & Declarative Portal First** (exact JSON schemas in [references/sdk-and-six-layers.md](references/sdk-and-six-layers.md)):
   - `public.gitlab` (`code.read`, **Demand-Driven**: connects with URL + Auth + Correlation ID Rules via `gitlab.merge_requests.search`, `gitlab.merge_requests.mine`, `gitlab.projects.list` + local workspace / System Adapter anchors; `projects` / `groups` are strictly **optional** narrowing filters—NEVER ask users to hand-type `group/repo` paths!), `public.jenkins` (`deployments.read`, **multi-instance** `jenkins-sit` / `jenkins-prod`, auto-discovers jobs via `jenkins.jobs.list`; `jobs` is strictly **optional**—NEVER require static job names!), `public.ical` (`calendar.read` / `calendar.subscribe`), `public.github` (`requirements.read` / `code.read`), `public.confluence` (`requirements.read` -> `work.document`), and `public.mattermost` (`tasks.read` -> `work.discussion`).
   - **Declarative Portal (`enterprise.<tenant>.portal`)**: zero-code `scopeConfig` (`baseUrl`, optional `loginUrl`, `reqEndpoint`, `todoEndpoint` with `path`, `method`, `bodyDefaults`/`bodyTemplate`, `itemsPath`, `hasMorePath`, `fieldMap`, `statusMap`) and `allowedOperations: ['portal.req.query', 'portal.todo.list']`.
2. **Pin `targetPlatformVersion`**: Set intranet versions (`gitlab-15.11`, `jenkins-2.387`) on each `SourceTopologyInstance` for offline prep and `check()` drift detection.
3. **L2 Custom TS/ESM Modules Only When Needed**: Implement `SourceConnector` + `SemanticMapper` against `@worknerve/contracts/adapter-sdk` (`readOnly: true`, `ReadPort`-only, `ADAPTER_SDK_VERSION` / `'1.0.0-draft'`), and declare `scopeConfig.operations` for custom endpoints.
4. **Populate All 6 Zero-Secret Layers (`TrustedAssetPackageManifest`)**:
   - Layer 1 (`topology`), Layer 2 (`semantics`), Layer 3 (`correlationRules`, `identityRules`), Layer 4 (`standards` incl. `git-commit`, `branch-naming`, and `calendarPolicy` precedence `enterprise-freeze > enterprise-workday > public-statutory > weekend`), Layer 5 (`authorities`, `consumptionHints`), and Layer 6 (`layers`, `fixtures`, `evidenceRefs`).
5. **Strict Lifecycle Gate**: `worknerve_workshop_preview_candidate` -> wait for human approval of the canonical SHA-256 digest -> hot-install via `worknerve_workshop_build_adapter` -> only then Stage B `worknerve_sources_status` / `worknerve_connect_source`.

## Custom Layer Design Guidance

- **Scope Split**: `enterprise` shared layers live in `manifest.json` Layer 6 `layers[]` (Git PR + SHA-256 approval); `personal` layers live in local SQLite (`personal-sqlite`) via Workbench topbar.
- **Presentations (`CustomLayerPresentation`)**: `timeline-track`, `overlay-band`, `side-feed`, `badge-alert`.
- **Preview-Hit-Count Gate**: Always run `worknerve_workshop_define_layer` (`action: 'preview'`) and verify non-zero `itemCount` + sample titles before saving to `manifest.json`.

## Hard Safety Boundaries

- **NEVER grep or read host bundles**: **STRICTLY FORBIDDEN** to grep, search, or read `D:\tools\dsh*` or bundled `host.js` files! Use [references/sdk-and-six-layers.md](references/sdk-and-six-layers.md) and `worknerve_workshop_discover` for exact schemas.
- **NEVER call `worknerve_connect_source` before approval + hot-install**: Follow `worknerve_workshop_preview_candidate` -> wait for human approval -> install -> Stage B `worknerve_connect_source`. For Stage A auth, use `worknerve_workshop_request_probe_credential`.
- **NEVER self-approve or self-install**: Human confirmation on the native inline approval card (or external SHA-256 digest lock) is mandatory.
- **Zero secrets/cookies in chat or artifacts**: Keep PATs, passwords, and Auth-B cookies strictly out of chat, manifests, L2 code, fixtures, and logs.
- **Strict `readOnly: true`, L2 write exclusion & no contract tampering**: Exclude mutating endpoints; never modify `@worknerve/contracts/adapter-sdk`, weaken gates, or probe hidden holdout oracles.
