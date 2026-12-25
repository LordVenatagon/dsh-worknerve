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
  worknerve-asset-revision: "2"
---

# WorkNerve Adapter Builder

Build contract-driven, zero-secret enterprise adapter packages (`@worknerve-enterprise/<org>-adapter`) by reusing the 6 official public plugins and declarative enterprise portal mode first, writing L2 custom TypeScript/ESM modules only when declarative mapping is insufficient.

## Scope & Non-Goals

- **Use when**: Turning verified platform evidence into a 6-layer `TrustedAssetPackageManifest` (`scope: 'enterprise'`), configuring multi-instance public plugins or declarative `enterprise.<tenant>.portal` instances, writing L2 custom read-only `SourceConnector` / `SemanticMapper` modules, previewing against read-only samples, and triggering native DSH inline approval & packaging.
- **Do not use for**: Guessing undocumented APIs without evidence, editing core/SDK schemas, asking users to paste raw secrets into chat, or self-approving/self-installing artifacts.
- **Progressive disclosure**: Load [references/sdk-and-six-layers.md](references/sdk-and-six-layers.md) on demand for the full 6-plugin + declarative portal catalog, exact `@worknerve/contracts/adapter-sdk` enums and candidate schemas (`work.document`, `work.discussion`, etc.), L2 `scopeConfig.operations` rules, and V1–V4 Holdout verification tiers.

## Conversational DSH Workshop Tool Flow

Execute the end-to-end Workshop build conversationally with these real DSH tools:

1. `worknerve_workshop_discover` — inspect SDK plugin IDs, `starterBaseTemplate`, exact `allowedOperations`, declarative `customPortalConvention`, `scopeConfigHints`, and local CLI/env readiness. For undocumented web portals, run pure-CDP local Chrome/Edge L0/L1/L2 exploration via `worknerve_workshop_probe_browser` (or `worknerve_workshop_probe_portal`; Auth-B cookies stay strictly local).
2. `worknerve_workshop_assemble_adapter` — validate zero-secret rules & SDK schema (`semantics[].kind`, `standards[].category`, `identityRules`, `consumptionHints`, `layers`, optional L2 `customModules` + `customModulesSource` + `holdoutCases`), compute canonical SHA-256 digest, and pass `requestApproval: true` when ready to pop up the **native DSH inline approval card** directly in chat.
3. `worknerve_workshop_preview_candidate` — run a non-persistent read-only dry-run preview (`manifestPath`, `check()` + sample records per source, including hot-loaded L2 modules) before human approval.
4. `worknerve_workshop_build_adapter` — run independent zero-env subprocess Holdout verification and emit the native inline 1-click approval card to package & hot-install `@worknerve-enterprise/<org>-adapter` without restarting DSH.
5. `worknerve_sources_status` & `worknerve_connect_source` — verify source readiness and configure personal credentials via `method: "prompt"` (**native DSH inline masked credential card**), `method: "browser-login"` (Auth-B local SSO login), `method: "env"`, or `method: "file"`. **NEVER ask users to paste raw tokens or cookies into chat!**
6. `worknerve_workshop_define_layer` & `worknerve_enterprise_workshop` — preview/save declarative workbench layers (`personal-save` / `enterprise-preview`) and run post-install read-only `status` / `check` / `sync`.

## Staged Engineering Workflow

1. **Reuse All 6 Official Public Plugins & Declarative Portal First**:
   - `public.gitlab`: `code.read` (`/api/v4` branches, commits, merge requests; `token` / `public`).
   - `public.jenkins`: `deployments.read` (**multi-instance** — bind N isolated `SourceTopologyInstance` entries such as `jenkins-sit`, `jenkins-prod`; `token` with `username:apiToken` / `public`).
   - `public.ical`: `calendar.read`, `calendar.subscribe` (`replace-window` RFC 5545 with `DURATION` & bounded `RRULE` expansion; `public` / `token`).
   - `public.github`: `requirements.read`, `code.read` (local `gh` CLI read-only check & GraphQL; `token` / `public`).
   - `public.confluence`: `requirements.read` (Server/DC & Cloud knowledge pages mapped to first-class `work.document`; `token` / `browser-session` / `public`).
   - `public.mattermost`: `tasks.read` (channel posts mapped to first-class `work.discussion` with pagination; `token` / `browser-session` / `public`).
   - **Declarative Enterprise Portal (`enterprise.<tenant>.portal`)**: configure zero-code `scopeConfig.baseUrl`, `reqEndpoint`, and `todoEndpoint` (`method: 'GET' | 'POST'`, `path`, `itemsPath`, `fieldMap`, `statusMap`) with `allowedOperations: ['portal.req.query', 'portal.todo.list']`.
2. **Pin `targetPlatformVersion`**: Declare expected intranet versions (e.g. `gitlab-15.11`, `jenkins-2.387`, `jenkins-2.440`) on each `SourceTopologyInstance` for offline prep and `check()` drift detection.
3. **Write L2 Custom TS/ESM Modules Only When Declarative Portal Cannot Express the Protocol**:
   - Implement `SourceConnector` + `SemanticMapper` against `@worknerve/contracts/adapter-sdk` (`readOnly: true`, `ReadPort`-only transport).
   - Pin `sdkVersion: '0.1.0-alpha.1'` (or `'1.0.0-draft'` / `import { ADAPTER_SDK_VERSION } from '@worknerve/contracts/adapter-sdk'`, resolved cleanly by the isolated validator shim).
   - Declare custom `scopeConfig.operations` for any custom HTTP endpoints beyond `portal.req.query` / `portal.todo.list`.
4. **Populate All 6 Zero-Secret Layers (`TrustedAssetPackageManifest`)**:
   - Complete Layer 1 (`topology`), Layer 2 (`semantics`), Layer 3 (`correlationRules`, `identityRules`), Layer 4 (`standards` such as `git-commit`, `branch-naming`, and `calendarPolicy` precedence `enterprise-freeze > enterprise-workday > public-statutory > weekend`), Layer 5 (`authorities`, `consumptionHints`), and Layer 6 (`layers`, `fixtures`, `evidenceRefs`).
5. **Preview, Holdout Verify & Inline Human Approval**:
   - Verify live field mapping via `worknerve_workshop_preview_candidate`, pass independent subprocess Holdout verification, and let the human approve the canonical SHA-256 digest via the native inline approval card.

## Hard Safety Boundaries

- **NEVER self-approve or self-install**: Passing validation or computing a SHA-256 digest is never approval. Human confirmation on the native inline approval card (or external SHA-256 digest lock) is mandatory.
- **Zero secrets or cookies in chat or artifacts**: Never ask users to paste PATs, passwords, or Auth-B browser SSO cookies in chat—always trigger `worknerve_connect_source`. Never embed secrets or private URLs in manifests, L2 code, fixtures, or logs.
- **Strict `readOnly: true` & L2 write exclusion**: Exclude all mutating endpoints from adapter manifests and `OperationDeclaration[]`.
- **No contract tampering or oracle probing**: Never modify `@worknerve/contracts/adapter-sdk`, weaken gates, or probe hidden holdout oracles.
