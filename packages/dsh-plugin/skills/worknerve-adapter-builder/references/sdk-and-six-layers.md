# Adapter SDK Reference, 6 Public Plugins, Declarative Portal & 6-Layer Substrate

Detailed engineering reference for `worknerve-adapter-builder` (ADR-0005 §1–§6, `@worknerve/contracts/adapter-sdk`).

## 1. Official Public Plugins & Declarative Enterprise Portal

Always reuse official public plugins or declarative portal mode before writing L2 custom code:

| Plugin ID | Capabilities & Emitted Candidates | Auth Modes | Operations & `scopeConfig` Notes |
| --- | --- | --- | --- |
| `public.gitlab` | `code.read` -> `CodeActivityCandidate` (`code.branch`, `code.commit`, `code.merge-request`) | `token`, `public` | Operations: `gitlab.version.read`, `gitlab.branches.list`, `gitlab.commits.list`, `gitlab.merge_requests.list`. `scopeConfig`: `{ baseUrl, project \| projects[] }`. Degrades gracefully on `/api/v4/version` `403` or GitLab `<15`. |
| `public.jenkins` | `deployments.read` -> `DeliveryRecordCandidate` (`delivery.build`, `delivery.deployment`) | `token`, `public` | Operations: `jenkins.info.read`, `jenkins.job.builds.list` (bounded `{0,20}` `tree=` slice). **Multi-instance**: bind N isolated `SourceTopologyInstance` entries (e.g. `jenkins-sit`, `jenkins-prod`). `scopeConfig`: `{ baseUrl, job \| jobs[], environment }`. Strips secret build params; credentials use `username:apiToken`. |
| `public.ical` | `calendar.read`, `calendar.subscribe` -> `CalendarCandidate` (`calendar.window`, `replace-window`) | `public`, `token` | Operation: `calendar.feed.read`. `scopeConfig`: `{ baseUrl, path, calendarRole, from, through, businessTimeZone }`. Supports RFC 5545 `DTEND`, `DURATION`, and bounded `RRULE`/`EXDATE`/`RECURRENCE-ID` expansion across `public-statutory`, `enterprise-workday`, `enterprise-freeze`, `enterprise-release`, and local-only `personal-private`. |
| `public.github` | `requirements.read`, `code.read` -> `RequirementCandidate`, `CodeActivityCandidate` | `token`, `public` | Operations: `github.cli.check`, `github.repository.read`. `scopeConfig`: `{ repo, perPage }`. Reuses local `gh` CLI login read-only without installing binaries. |
| `public.confluence` | `requirements.read` -> `DocumentCandidate` (`kind: 'work.document'`, `resourceType: 'confluence.page'`) | `token`, `browser-session`, `public` | Operations: `confluence.spaces.list`, `confluence.content.list`. `scopeConfig`: `{ baseUrl, spaceKey?, limit? }`. Supports Server/DC (`/rest/api`) & Cloud (`/wiki/rest/api`); never fabricates fake requirements from wiki pages. |
| `public.mattermost` | `tasks.read` -> `DiscussionCandidate` (`kind: 'work.discussion'`, `resourceType: 'mattermost.post'`) | `token`, `browser-session`, `public` | Operations: `mattermost.system.ping`, `mattermost.user.me`, `mattermost.channel.posts.list`. `scopeConfig`: `{ baseUrl, channelId, perPage? }`. Emits multi-page `nextPageToken`; never fabricates overdue standalone todos from chat posts. |
| `enterprise.<tenant>.portal` | `requirements.read`, `tasks.read` -> `RequirementCandidate`, `TaskCandidate` (optional `requirementRef`) | `browser-session`, `token`, `public` | **L1 Declarative Portal Mode** (zero custom TS needed). Operations: `portal.req.query`, `portal.todo.list`. Configure `reqEndpoint` & `todoEndpoint` in `scopeConfig` (see §1.1). |

### 1.1 Declarative Enterprise Portal `scopeConfig` (`enterprise.<tenant>.portal`)

For internal requirement & standalone todo portals with JSON REST/POST search endpoints, configure declarative mapping directly in `SourceTopologyInstance.scopeConfig`:

```json
{
  "baseUrl": "https://portal.corp.internal",
  "reqEndpoint": {
    "method": "POST",
    "path": "/pms/v2/story/search",
    "itemsPath": "data.records",
    "hasMorePath": "data.hasMore",
    "fieldMap": {
      "id": "id",
      "displayId": "storyCode",
      "title": "storyName",
      "status": "stateId",
      "plannedDate": "releaseDay",
      "actualDate": "doneDay",
      "owner": "ownerName"
    },
    "statusMap": {
      "30": { "phase": "testing", "completion": "not-complete" },
      "90": { "phase": "released", "completion": "complete" }
    }
  },
  "todoEndpoint": {
    "method": "POST",
    "path": "/pms/v2/todo/list",
    "itemsPath": "data.records",
    "fieldMap": {
      "id": "id",
      "displayId": "taskCode",
      "title": "title",
      "taskType": "category",
      "requirementRef": "storyCode",
      "status": "stateId",
      "plannedDate": "dueDate",
      "assignee": "assigneeName"
    }
  }
}
```

### 1.2 Declaring `targetPlatformVersion`
- Set `targetPlatformVersion` on each `SourceTopologyInstance` (e.g. `gitlab-15.11`, `jenkins-2.387`, `jenkins-2.440`) when preparing substrates offline or in dual-network workflows.
- At runtime, each instance executes `check()` to report actual `serverVersion` and `limitations`, degrading cleanly without crashing or fabricating fields.

## 2. L2 Custom TypeScript / ESM Connector & Mapper (`@worknerve/contracts/adapter-sdk`)

Write L2 custom modules (`customModules` + `customModulesSource`) **only** when a self-built platform cannot be expressed via declarative `reqEndpoint`/`todoEndpoint`:

1. **Manifest & SDK Version Pinning (`AdapterPluginManifest`)**:
   - Use `sdkVersion: '0.1.0-alpha.1'` (or `'1.0.0-draft'` / `import { ADAPTER_SDK_VERSION } from '@worknerve/contracts/adapter-sdk'`, which the isolated subprocess validator and L2 hot-loader shim resolve cleanly without `ERR_MODULE_NOT_FOUND`), `protocolVersion: '1.0.0-rc.2'`, and `readOnly: true`.
   - Declare `supportedAuthModes` (`'browser-session'`, `'token'`, `'public'`).
   - Declare every `OperationDeclaration` with `readOnly: true` (`method: 'GET' | 'POST' | 'GRAPHQL' | 'ICAL' | 'CUSTOM_READ'`). Exclude all L2 write/mutation endpoints.
2. **Custom `scopeConfig.operations` for Non-Default Endpoints**:
   - Whenever an L2 plugin declares operation keys beyond `portal.req.query` / `portal.todo.list` (for example `custom.defect.search`), declare `scopeConfig.operations` on its `SourceTopologyInstance` (list or map of `{ operation, method: 'GET' | 'POST', path, queryParams?, bodyTemplate? }`) so `ScopedHttpTransport` registers `${sourceInstanceId}::${operation}` on the host allow-list!
3. **Connector (`SourceConnector`)**:
   - Implement `check(ctx, port)` and `readPage(ctx, req, port)` strictly over injected `ReadPort.read(operationKey, params, ctx.signal)`.
   - Never import `node:fs`, `node:child_process`, raw HTTP clients, SQLite, or credentials/cookies. Honor `ctx.signal` and return accurate `AdapterFailureCode` values (`unauthenticated`, `forbidden`, `rate-limited`, `cursor-invalid`, `contract-drift`, `inconsistent-page`, `invalid-data`, `revoked`).
4. **Mapper (`SemanticMapper`) & Exact `NormalizedCandidate` Union**:
   - Pure deterministic `map(input: MappingInput): MappingOutput` emitting:
     - `RequirementCandidate`: `kind: 'work.requirement'`
     - `TaskCandidate`: `kind: 'work.task' | 'work.defect' | 'work.incident' | 'work.change'` (**optional** `requirementRef` preserves standalone todos without fake parent requirements)
     - `CodeActivityCandidate`: `kind: 'code.branch' | 'code.commit' | 'code.merge-request'`
     - `DeliveryRecordCandidate`: `kind: 'delivery.build' | 'delivery.deployment'`
     - `CalendarCandidate`: `kind: 'calendar.window'`, `mode: 'replace-window'`
     - `DocumentCandidate`: `kind: 'work.document'` (`entityId`, `sourceInstanceId`, `resourceType`, `title`, `summary?`, `url?`, `version?`, `updatedAt?`, `author?`, `spaceKey?`, `linkedEntityIds?`)
     - `DiscussionCandidate`: `kind: 'work.discussion'` (`entityId`, `sourceInstanceId`, `resourceType`, `title`, `body?`, `url?`, `occurredAt?`, `author?`, `channelName?`, `linkedEntityIds?`)
   - Emit raw `LinkHint` clues (`exact-id`, `exact-display-id`, `title-match`, `branch-name`, `commit-sha`) with `ruleId`; never hardcode tenant regexes inside public plugins.

## 3. Exact Enums & 6-Layer Substrate (`TrustedAssetPackageManifest`)

Use `formatVersion: '1'` and `scope: 'enterprise'` (never set `systemId` on an enterprise package):

- **Layer 1 — Platform Access & Multi-Instance Topology (`plugins`, `topology`, optional `customModules`)**:
  - Unique `instanceId` & `sourceInstanceId`, `pluginId`, `pluginVersion`, `targetPlatformVersion`, `authMode` (`'token' | 'browser-session' | 'public'`), strict `allowedHosts`, `allowedOperations`, and zero-secret `scopeConfig`.
  - Optional `customModules`: `{ moduleId, pluginId, entry: 'connectors/<name>.mjs', exportName, sha256: 'sha256:...', language: 'esm' | 'ts', groupKey }`.
- **Layer 2 — Object & Semantic Descriptors (`semantics`)**:
  - Exact `semantics[].kind` enum (`SemanticDescriptor['kind']`):
    `'state-term' | 'milestone-term' | 'relation-term' | 'task-type-term' | 'calendar-term'`.
  - Include `semanticId`, `applicability`, `definition`, `canonicalTarget`, `groupKey`, and `evidenceRefs`.
- **Layer 3 — Cross-Platform Correlation & Identity Alignment (`correlationRules`, `identityRules`)**:
  - `correlationRules[]`: `fromKinds`, `targetKind`, `relationType` (`'belongs_to' | 'implements' | 'verifies' | 'produces' | 'depends_on' | 'blocked_by' | 'related_to'`), `matchMode` (`'exact-id' | 'exact-display-id' | 'title-match' | 'branch-name' | 'commit-sha'`), `sourceField`, optional regex `pattern` (capture group 1), `groupKey`.
  - `identityRules[]`: `{ ruleId, sourceInstanceId, fieldPath, identityDomain, role: 'owner' | 'developer' | 'author' | 'triggerer' | 'reviewer' }` (alignment never grants permission union).
- **Layer 4 — Enterprise Standards & Calendar Policy (`standards`, `calendarPolicy`)**:
  - Exact `standards[].category` enum (`EnterpriseStandardCategory`):
    `'git-commit' | 'branch-naming' | 'merge-policy' | 'release-window' | 'calendar-policy' | 'documentation' | 'engineering-constraint' | 'system-knowledge'`.
  - `calendarPolicy`: `businessTimeZone`, `freezeBlocksRelease`, and explicit overlay `precedence`: `['enterprise-freeze', 'enterprise-workday', 'public-statutory', 'weekend']`.
- **Layer 5 — Authority Boundaries & Consumption Hints (`authorities`, `consumptionHints`)**:
  - `authorities[]`: `{ declarationId, sourceInstanceId, entityKind, authoritativeFields, nonAuthoritativeClaims?, groupKey }` (e.g. build/deployment success never overwrites formal requirement completion).
  - `consumptionHints[]`: `{ hintId, targetSemanticId, surface: 'workbench' | 'agent' | 'both', label, explanation, constraints? }` (pure data, never executable instructions).
- **Layer 6 — Declarative Workbench Layers, Fixtures & Governance (`layers`, `fixtures`, `evidenceRefs`)**:
  - Optional `layers[]` (`presentation: 'timeline-track' | 'overlay-band' | 'side-feed' | 'badge-alert'`, declarative `filter`), `fixtures[]` (`positive` / `counterexample`), and `evidenceRefs[]`.
  - Exclude all 4 personal/runtime categories: (1) personal tokens, Auth-B cookies, and private calendar URLs; (2) personal `PER-002` perception preferences; (3) local sync cursors/committed facts; (4) single-system `scope: 'system'` packages.

## 4.Conversational Preview, Holdout Verification & Native Inline Cards

1. **Assemble & Inline Approval (`worknerve_workshop_assemble_adapter`)**: Pass `requestApproval: true` once verified to trigger the native DSH inline approval card directly in chat (or run `worknerve_workshop_preview_candidate` first to inspect live read-only sample mappings).
2. **Independent Subprocess Holdout Verification (`worknerve_workshop_build_adapter`)**:
   - **V1 (Read & Auth Contract)**: Pagination, error envelopes, host/operation allow-lists, Auth-A/B/C failure handling, revocation fail-closed.
   - **V2 (Standard Structure & Schema)**: Candidate shapes (`work.document`, `work.discussion`, optional `requirementRef`), zero-secret manifest (`findForbiddenSecretPath`, `validatePluginManifest`, `validateAssetPackageManifest`), canonical JSON digest.
   - **V3 (Semantic & Correlation Truth)**: Workflow-scoped states, standalone todos, duplicate-title `candidate` downgrade, multi-hop stitching, authority arbitration.
   - **V4 (Consumption & Boundary Safety)**: Projection fidelity, non-executable hints, zero unauthorized target leakage, zero hidden-oracle probing.
   - **Hard Security Gates**: Any secret leak, L2 write admission, self-approval attempt, or unauthorized host access immediately blocks packaging.
3. **Zero-Secret Personal Credential Setup (`worknerve_sources_status` + `worknerve_connect_source`)**:
   - Call `worknerve_sources_status` to list unauthenticated sources, then call `worknerve_connect_source` with `method: "prompt"` (inline masked credential input card in chat) or `method: "browser-login"` (Auth-B browser SSO cookie capture directly to local SQLite).
