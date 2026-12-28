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
  worknerve-asset-revision: "6"
---

# WorkNerve Adapter Builder

Build contract-driven, zero-secret enterprise adapter packages (`@worknerve-enterprise/<org>-adapter`) by reusing the 6 official public plugins and declarative enterprise portal mode first, writing L2 custom TS/ESM modules only when declarative mapping is insufficient.

## Scope & Non-Goals

- **Use when**: Turning verified evidence into a 6-layer `TrustedAssetPackageManifest` (`scope: 'enterprise'`), configuring multi-instance public plugins or declarative `enterprise.<tenant>.portal`, authoring L2 read-only `SourceConnector` / `SemanticMapper` modules, previewing samples, and triggering inline approval & packaging.
- **Do not use for**: Guessing undocumented APIs, editing core/SDK schemas, grepping host bundles, pasting secrets in chat, or self-approving artifacts.
- **Progressive disclosure**: Load [references/sdk-and-six-layers.md](references/sdk-and-six-layers.md) for copy-ready JSON `scopeConfig` & `allowedOperations` schemas across declarative portals and all 6 public plugins, `@worknerve/contracts/adapter-sdk` shapes, L2 `scopeConfig.operations`, and V1–V4 Holdout verification tiers.

## Conversational DSH Workshop Tool Flow

1. `worknerve_workshop_discover` — inspect SDK plugin IDs, `starterBaseTemplate`, `allowedOperations`, and `scopeConfigHints`. Probe sources via `probe_source` / `probe_portal` / `request_probe_credential` (declare dynamic `fields` matching actual platform auth; Auth-B cookies stay local and reuse in Dry-Run & Stage B).
2. `worknerve_workshop_assemble_adapter` — validate zero-secret rules & SDK schema (`semantics[].kind`, `standards[].category`, `identityRules`, `consumptionHints`, `layers`, optional L2 `customModules` + `customModulesSource` + `holdoutCases`), compute SHA-256 digest, and pass `requestApproval: true` for inline approval.
3. `worknerve_workshop_preview_candidate` — run read-only dry-run preview (`manifestPath`, `check()` + per-source samples, reusing Stage-A `candidateProbeCredentials` & local Auth-B cookies without duplicate prompts, incl. hot-loaded L2 modules) before human approval.
4. `worknerve_workshop_build_adapter` — run subprocess Holdout verification and pop inline approval to package & hot-install `@worknerve-enterprise/<org>-adapter` without restarting DSH.
5. `worknerve_sources_status` & `worknerve_connect_source` — **ONLY AFTER human approval + hot-install (Stage B)**! Connect remaining credentials (`method: "prompt" | "browser-login" | "env" | "file"`).
6. `worknerve_workshop_define_layer` & `worknerve_enterprise_workshop` — preview/save declarative layers and run post-install read-only `status` / `check` / `sync`.

## Staged Engineering Workflow

1. **Reuse All 6 Official Public Plugins & Declarative Portal First** (schemas in [references/sdk-and-six-layers.md](references/sdk-and-six-layers.md)):
   - `public.gitlab` (`code.read`, **Demand-Driven**: URL + Auth + Correlation ID Rules via `gitlab.merge_requests.search`, `gitlab.merge_requests.mine`, `gitlab.projects.list` + local workspace / System Adapter anchors; `projects`/`groups` optional—never require static `group/repo`!), `public.jenkins` (`deployments.read`, **multi-instance** `jenkins-sit` / `jenkins-prod`, auto-discovers via `jenkins.jobs.list`; `jobs` optional!), `public.ical` (`calendar.read` / `calendar.subscribe`), `public.github` (`requirements.read` / `code.read`), `public.confluence` (`requirements.read` -> `work.document`), `public.mattermost` (`tasks.read` -> `work.discussion`).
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
- **Plain-Language User Communication Rule**: Speak clear business outcomes to the user (which platforms are connected, what sample requirements/MRs/builds were verified in preview, and what clicking Option 1 will do); hide raw internal engineering jargon (`/api/json`, `404`, `color=notbuilt`, `6 层零凭据草稿`, `未验证假设`) from normal user summaries unless technical diagnostics are requested; keep numbered choice titles (`<= 36` chars) crisp and outcome-driven (e.g. `生成并预览企业连接包`, `确认并发起安装审批`, `补连其他平台`).

## Hard Safety Boundaries

- **NEVER grep or read host bundles**: Forbidden to grep/read `D:\tools\dsh*` or `host.js`! Use [references/sdk-and-six-layers.md](references/sdk-and-six-layers.md) and `worknerve_workshop_discover`.
- **NEVER call `worknerve_connect_source` before approval + hot-install**: Follow `preview_candidate` -> human approval -> install -> Stage B `worknerve_connect_source` (Stage A uses `request_probe_credential`).
- **NEVER self-approve or self-install**: Human confirmation on the inline approval card (or external SHA-256 digest lock) is mandatory.
- **Zero secrets/cookies in chat or artifacts**: Keep PATs, passwords, and Auth-B cookies strictly out of chat, manifests, L2 code, fixtures, and logs.
- **Strict `readOnly: true`, L2 write exclusion & no contract tampering**: Exclude mutating endpoints; never modify `@worknerve/contracts/adapter-sdk`, weaken gates, or probe hidden holdout oracles.
