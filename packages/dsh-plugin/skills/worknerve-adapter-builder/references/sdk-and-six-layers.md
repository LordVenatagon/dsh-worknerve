# Adapter SDK Reference, Public Plugins & 6-Layer Zero-Secret Substrate

Detailed engineering reference for `worknerve-adapter-builder` (ADR-0005, DD-08 §2.2–2.3, `@worknerve/contracts/adapter-sdk` `1.0.0-draft`).

## 1. Official Public Plugins (Always Reuse Before Writing Custom Code)

| Plugin ID | Capabilities | Auth Modes | Transport & Version Notes |
| --- | --- | --- | --- |
| `public.gitlab` | `code.read` | `token` | Official REST `/api/v4` via `ReadPort` (`gitlab.version.read`, `branches`, `commits`, `merge_requests`); `check()` probes server version and degrades cleanly if `/api/v4/version` is `403` or GitLab `<15`. |
| `public.jenkins` | `deployments.read` | `token` | Remote JSON API with narrow `tree=` queries (`jenkins.info.read`, `jenkins.job.builds.list`). **Multi-instance**: bind one plugin to N independent `SourceTopologyInstance` entries (e.g. `jenkins-sit`, `jenkins-prod`), each with isolated cursors, credentials, and fault domains. Filters secret build params and falls back gracefully when Git BuildData is absent. |
| `public.ical` | `calendar.read`, `calendar.subscribe` | `public`, `token` | Strict fail-closed RFC 5545 `replace-window` parser (`calendar.feed.read`). Supports `public-statutory`, `enterprise-workday`, `enterprise-freeze`, `enterprise-release`, and local-only `personal-private`. |
| `public.github` | `requirements.read`, `code.read` | `token` | Reuses local `gh` CLI read-only verification (`github.cli.check`, `github.repository.read`); Core verifies login identity and never installs or manages external CLI binaries. |

### Declaring `targetPlatformVersion`
- Set `targetPlatformVersion` on each `SourceTopologyInstance` (for example `gitlab-15.11`, `jenkins-2.387`, `jenkins-2.440`) when preparing offline substrates externally.
- Inside the intranet, every instance executes `check()` against the real server to report actual `serverVersion` and `limitations`, degrading gracefully to minimum provable clues without crashing or fabricating data.

## 2. Custom TypeScript Connector & Mapper (`@worknerve/contracts/adapter-sdk`)

Write custom TypeScript only for undocumented self-built platforms (e.g., internal requirement & standalone todo portals) not covered by public plugins:

1. **Manifest (`AdapterPluginManifest`)**:
   - Pin `sdkVersion: ADAPTER_SDK_VERSION` (`'1.0.0-draft'`), `protocolVersion: '1.0.0-rc.2'`, and `readOnly: true`.
   - Declare `supportedAuthModes` (e.g. `['browser-session']` for Auth-B SSO portals, or `['token']`).
   - Declare every `OperationDeclaration` with `readOnly: true`. HTTP `POST` is explicitly supported (`method: 'POST'`) for self-built read-only query APIs; mutating endpoints remain excluded.
   - Ensure every capability's `operationKeys` and `dependsOn` resolve cleanly (`validatePluginManifest`).
2. **Connector (`SourceConnector`)**:
   - Implement `check(ctx, port)` and `readPage(ctx, req, port)`.
   - Perform all reads exclusively through the injected `ReadPort.read(operationKey, params, ctx.signal)`. Never access raw credentials, cookies, arbitrary URLs, filesystem secrets, SQLite, or other users' contexts.
   - Honor `ctx.signal`, return `AdapterFailure` codes (`unauthenticated`, `forbidden`, `rate-limited`, `contract-drift`, `revoked`, etc.) accurately, and never fabricate `complete` coverage when pagination is truncated.
3. **Mapper (`SemanticMapper`)**:
   - Pure deterministic `map(input: MappingInput): MappingOutput`.
   - Emit first-class normalized candidates:
     - `RequirementCandidate` (`kind: 'work.requirement'`)
     - `TaskCandidate` (`kind: 'work.task' | 'work.defect' | 'work.incident' | 'work.change'`, with **optional** `requirementRef` so standalone/unlinked todos stay intact without fabricating a parent requirement)
     - `CodeActivityCandidate` (`code.branch` / `code.commit` / `code.merge-request`)
     - `DeliveryRecordCandidate` (`delivery.build` / `delivery.deployment`)
     - `CalendarCandidate` (`calendar.window`, `mode: 'replace-window'`)
   - Emit raw `LinkHint` clues (`exact-id`, `exact-display-id`, `title-match`, `branch-name`, `commit-sha`) with `ruleId` and `evidenceRef`; let the Core Correlation Engine resolve multi-hop links asynchronously (`confirmed` on unique verified hit, `candidate` on duplicate/ambiguous hit).

## 3. The 6-Layer Zero-Secret Enterprise Substrate (`TrustedAssetPackageManifest`)

Use `formatVersion: '1'` and `scope: 'enterprise'` (never set `systemId` on an enterprise package):

1. **Layer 1 — Platform Access & Multi-Instance Topology (`plugins`, `topology`)**:
   - Pinned `pluginId`/`pluginVersion`, unique `instanceId` and `sourceInstanceId`, `targetPlatformVersion`, `authMode`, strict `allowedHosts`, `allowedOperations`, and non-secret `scopeConfig`.
2. **Layer 2 — Object & Semantic Descriptors (`semantics`)**:
   - `SemanticDescriptor[]` (`formatVersion: '0.1'`, `state-term`, `milestone-term`, `relation-term`, `task-type-term`, `calendar-term`) with workflow-scoped `applicability`, `canonicalTarget`, `groupKey`, and `evidenceRefs`.
3. **Layer 3 — Cross-Platform Correlation & Identity Alignment (`correlationRules`, `identityRules`)**:
   - Declarative `CorrelationRuleSpec[]` (validated regex `pattern`, `sourceField`, `matchMode`, `groupKey`) configured from verified Workshop samples—never hardcoded in Core.
   - `IdentityAlignmentRule[]` mapping source fields to `identityDomain` and explicit `role` (`owner`, `developer`, `author`, `triggerer`, `reviewer`). Identity alignment never grants permission union.
4. **Layer 4 — Enterprise Standards & Shared Knowledge (`standards`, `calendarPolicy`)**:
   - `EnterpriseStandardSpec[]` (`git-commit`, `branch-naming`, `merge-policy`, `release-window`, `calendar-policy`, `documentation`, `engineering-constraint`). Dual-use: supports parsing during reads and injects shared norms into onboarding & bound Agent contexts.
   - `CalendarPolicySpec`: defines `businessTimeZone`, `freezeBlocksRelease`, and explicit overlay precedence: `['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend']`.
5. **Layer 5 — Authority Boundaries & Consumption Hints (`authorities`, `consumptionHints`)**:
   - `AuthorityDeclaration[]` enforcing field-level source authority (for example, `delivery.build` / `delivery.deployment` success is listed in `nonAuthoritativeClaims` for requirement/task formal completion).
   - `ConsumptionHint[]` providing pure-data terminology and presentation notes for workbench and Agent surfaces (never executable instructions).
6. **Layer 6 — Evidence, Regression Fixtures & Governance (`fixtures`, `evidenceRefs`)**:
   - Positive and counterexample `AdapterTestFixture[]` entries tagged by `groupKey`, plus `evidenceRefs`.
   - Approval is **never** inside the manifest JSON: external reviewers inspect the package and lock its canonical SHA-256 digest out-of-band.

### Four Categories Strictly Excluded From Shared Enterprise Artifacts
1. Personal credentials, PATs, Auth-B browser SSO cookies, and token-bearing private calendar URLs (kept strictly in each user's local Credential Broker).
2. Personal focus lists, watches, and UI preferences.
3. Local per-user sync cursors, caches, and committed facts.
4. Single-business-system vertical knowledge/resources (stored in separate `scope: 'system'` packages that may narrow—never weaken—enterprise security and authority rules).

## 4. Holdout Verification & Failure Routing

Run static checks (`validatePluginManifest`, `validateAssetPackageManifest`, `findForbiddenSecretPath`) followed by independent holdout verification:

- **V1 (Read & Auth Contract)**: Pagination, error envelopes, host/operation allow-lists, Auth-A/B/C failure handling, revocation fail-closed. -> Fix Connector/Topology.
- **V2 (Standard Structure & Schema)**: Candidate shapes, optional `requirementRef`, zero-secret manifest validity, deterministic canonical JSON. -> Fix Mapper/Manifest.
- **V3 (Semantic & Correlation Truth)**: Workflow-scoped status rules, standalone todos, duplicate-title `candidate` downgrade, multi-hop stitching, authority arbitration (build success != requirement completion), unknown preserved. -> Return to Inspector evidence or refine Layer 2/3/5 rules.
- **V4 (Consumption & Boundary Safety)**: Projection fidelity, non-executable hints, no unauthorized target leakage, no hidden-oracle probing. -> Fix projection/boundaries; escalate core defects via governance.
- **Hard Security Gates**: Any secret leak, L2 write admission, self-approval attempt, or unauthorized host access immediately blocks the candidate and cannot be offset by passing other tests.
