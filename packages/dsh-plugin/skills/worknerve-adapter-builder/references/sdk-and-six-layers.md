# Adapter SDK Reference, 6 Public Plugins, Declarative Portal & 6-Layer Substrate

Detailed engineering reference for `worknerve-adapter-builder` (ADR-0005 §1–§6, `@worknerve/contracts/adapter-sdk`).

## 1. Official Public Plugins & Declarative Enterprise Portal

Always reuse official public plugins or declarative portal mode before writing L2 custom code:

| Plugin ID | Capabilities & Emitted Candidates | Auth Modes | Operations & `scopeConfig` Notes |
| --- | --- | --- | --- |
| `public.gitlab` | `code.read` -> `CodeActivityCandidate` (`code.branch`, `code.commit`, `code.merge-request`) | `token`, `public` | **Demand-Driven by default**: `gitlab.version.read`, `gitlab.merge_requests.search`, `gitlab.merge_requests.mine`, `gitlab.projects.list` (plus optional project-scoped `gitlab.branches.list`, `gitlab.commits.list`, `gitlab.merge_requests.list`). `scopeConfig`: `{ baseUrl, tokenHeader? }` — `projects` / `project` / `groups` are strictly **optional** narrowing filters, NEVER required! Degrades gracefully on `/api/v4/version` `403` or GitLab `<15`. |
| `public.jenkins` | `deployments.read` -> `DeliveryRecordCandidate` (`delivery.build`, `delivery.deployment`) | `token`, `public` | Operations: `jenkins.info.read`, `jenkins.jobs.list`, `jenkins.job.builds.list` (bounded `{0,20}` `tree=` slice). **Multi-instance**: bind N isolated `SourceTopologyInstance` entries (e.g. `jenkins-sit`, `jenkins-prod`). `scopeConfig`: `{ baseUrl, environment?, tokenHeader? }` — `jobs` / `job` are strictly **optional** narrowing filters, NEVER required (auto-discovers jobs when omitted). Strips secret build params; credentials use `username:apiToken`. |
| `public.ical` | `calendar.read`, `calendar.subscribe` -> `CalendarCandidate` (`calendar.window`, `replace-window`) | `public`, `token` | Operation: `calendar.feed.read`. `scopeConfig`: `{ baseUrl, path, calendarRole, from, through, businessTimeZone }`. Supports RFC 5545 `DTEND`, `DURATION`, and bounded `RRULE`/`EXDATE`/`RECURRENCE-ID` expansion across `public-statutory`, `enterprise-workday`, `enterprise-freeze`, `enterprise-release`, and local-only `personal-private`. |
| `public.github` | `requirements.read`, `code.read` -> `RequirementCandidate`, `CodeActivityCandidate` | `token`, `public` | Operations: `github.cli.check`, `github.repository.read`. `scopeConfig`: `{ repo, perPage }`. Reuses local `gh` CLI login read-only without installing binaries. |
| `public.confluence` | `requirements.read` -> `DocumentCandidate` (`kind: 'work.document'`, `resourceType: 'confluence.page'`) | `token`, `browser-session`, `public` | Operations: `confluence.spaces.list`, `confluence.content.list`. `scopeConfig`: `{ baseUrl, spaceKey?, limit? }`. Supports Server/DC (`/rest/api`) & Cloud (`/wiki/rest/api`); never fabricates fake requirements from wiki pages. |
| `public.mattermost` | `tasks.read` -> `DiscussionCandidate` (`kind: 'work.discussion'`, `resourceType: 'mattermost.post'`) | `token`, `browser-session`, `public` | Operations: `mattermost.system.ping`, `mattermost.user.me`, `mattermost.channel.posts.list`. `scopeConfig`: `{ baseUrl, channelId, perPage? }`. Emits multi-page `nextPageToken`; never fabricates overdue standalone todos from chat posts. |
| `enterprise.<tenant>.portal` | `requirements.read`, `tasks.read` -> `RequirementCandidate`, `TaskCandidate` (optional `requirementRef`) | `browser-session`, `token`, `public` | **L1 Declarative Portal Mode** (zero custom TS needed). Operations: `portal.req.query`, `portal.todo.list`. Configure `reqEndpoint` & `todoEndpoint` in `scopeConfig` (see §1.1). |

### 1.1 Declarative Enterprise Portal `scopeConfig` & `allowedOperations` (`enterprise.<tenant>.portal`)

For internal requirement & standalone todo portals with JSON `GET`/`POST` search endpoints, use the **exact** keys consumed by the declarative `json-portal` runtime (`SourceTopologyInstance` sibling `allowedOperations: ["portal.req.query", "portal.todo.list"]`). **Never** grep `D:\tools\dsh*` or bundled `host.js` files to discover these keys—use this authoritative schema directly:

```json
{
  "pluginId": "enterprise.<tenant>.portal",
  "authMode": "browser-session",
  "allowedHosts": ["portal.corp.internal"],
  "allowedOperations": ["portal.req.query", "portal.todo.list"],
  "scopeConfig": {
    "baseUrl": "https://portal.corp.internal",
    "loginUrl": "https://portal.corp.internal/login",
    "tokenHeader": "bearer",
    "pageSize": 20,
    "reqEndpoint": {
      "path": "/pms/v2/story/search",
      "method": "POST",
      "queryParams": {},
      "bodyDefaults": { "page": 1, "pageSize": 20 },
      "bodyTemplate": { "page": "{page}", "pageSize": "{pageSize}" },
      "headers": {},
      "itemsPath": "data.records",
      "hasMorePath": "data.hasMore",
      "cursorParam": "cursor",
      "nextCursorPath": "data.nextCursor",
      "fieldMap": {
        "id": "id",
        "displayId": "storyCode",
        "title": "storyName",
        "status": "stateId",
        "plannedDate": "releaseDay",
        "actualDate": "doneDay",
        "owner": "ownerName",
        "revision": "updatedAt"
      },
      "statusMap": {
        "30": { "phase": "testing", "completion": "not-complete" },
        "90": { "phase": "released", "completion": "complete" }
      }
    },
    "todoEndpoint": {
      "path": "/pms/v2/todo/list",
      "method": "POST",
      "queryParams": {},
      "bodyDefaults": { "page": 1, "pageSize": 20 },
      "bodyTemplate": { "page": "{page}", "pageSize": "{pageSize}" },
      "headers": {},
      "itemsPath": "data.records",
      "hasMorePath": "data.hasMore",
      "cursorParam": "cursor",
      "nextCursorPath": "data.nextCursor",
      "fieldMap": {
        "id": "id",
        "displayId": "taskCode",
        "title": "title",
        "taskType": "category",
        "requirementRef": "storyCode",
        "status": "stateId",
        "plannedDate": "dueDate",
        "actualDate": "completedDate",
        "assignee": "assigneeName",
        "revision": "updatedAt"
      },
      "statusMap": {
        "10": { "phase": "in-progress", "completion": "not-complete" },
        "90": { "phase": "done", "completion": "complete" }
      }
    }
  }
}
```

- **Pagination key notes (exact runtime contract)**:
  - Default numeric paging sends `{ page, pageSize }` (or query params `page`, `pageSize` on `GET`). If a portal expects custom body parameter names (e.g. `pageNo` / `limit`), map them in `bodyTemplate` (`{ "pageNo": "{page}", "limit": "{pageSize}" }`) rather than inventing unsupported keys.
  - Omit `cursorParam` / `nextCursorPath` when using numeric `page`/`pageSize` + `hasMorePath` paging; include them only for cursor-driven APIs.
  - Omit `loginUrl` when `authMode` is `'token'` or `'public'`; omit `tokenHeader` when `authMode` is `'browser-session'` or `'public'`.
  - Never include auth/cookie headers (`Authorization`, `Cookie`, `PRIVATE-TOKEN`) inside `headers`—they are stripped fail-closed and supplied exclusively by the Credential Broker.

### 1.2 Copy-Ready `scopeConfig` & `allowedOperations` for All 6 Public Plugins

#### `public.gitlab` (`code.read`, Demand-Driven — `projects` / `groups` optional)
```json
{
  "pluginId": "public.gitlab",
  "authMode": "token",
  "allowedHosts": ["gitlab.corp.internal"],
  "allowedOperations": [
    "gitlab.version.read",
    "gitlab.merge_requests.search",
    "gitlab.merge_requests.mine",
    "gitlab.projects.list"
  ],
  "scopeConfig": {
    "baseUrl": "https://gitlab.corp.internal",
    "perPage": 20,
    "tokenHeader": "private-token"
  }
}
```
*(Enterprise Adapter connects GitLab with **URL + Auth + Correlation ID Rules** only: sync queries active requirement/task IDs via `gitlab.merge_requests.search` + current member's MRs via `gitlab.merge_requests.mine` + local workspace / System Adapter anchors. `projects` / `project` / `groups`—along with `gitlab.branches.list`, `gitlab.commits.list`, `gitlab.merge_requests.list`—are strictly **optional** narrowing filters, NEVER required; never ask users to hand-type `group/repo` paths.)*

#### `public.jenkins` (`deployments.read`, multi-instance — `jobs` optional)
```json
{
  "pluginId": "public.jenkins",
  "authMode": "token",
  "environment": "sit",
  "allowedHosts": ["jenkins-sit.corp.internal"],
  "allowedOperations": [
    "jenkins.info.read",
    "jenkins.jobs.list",
    "jenkins.job.builds.list"
  ],
  "scopeConfig": {
    "baseUrl": "https://jenkins-sit.corp.internal",
    "environment": "sit",
    "maxBuilds": 20,
    "tokenHeader": "basic"
  }
}
```
*(Enterprise Adapter auto-discovers jobs via `jenkins.jobs.list` when `jobs` / `job` is omitted. `jobs` / `job` are strictly **optional** narrowing filters, NEVER required; never ask users to hand-type static Jenkins job names.)*

#### `public.github` (`requirements.read`, `code.read`)
```json
{
  "pluginId": "public.github",
  "authMode": "token",
  "allowedHosts": ["api.github.com"],
  "allowedOperations": ["github.cli.check", "github.repository.read"],
  "scopeConfig": {
    "repo": "owner/repo",
    "perPage": 10
  }
}
```

#### `public.confluence` (`requirements.read` -> `work.document`)
```json
{
  "pluginId": "public.confluence",
  "authMode": "token",
  "allowedHosts": ["wiki.corp.internal"],
  "allowedOperations": ["confluence.spaces.list", "confluence.content.list"],
  "scopeConfig": {
    "baseUrl": "https://wiki.corp.internal/confluence",
    "spaceKey": "ENG",
    "spaceKeys": ["ENG", "ARCH"],
    "type": "page",
    "limit": 10,
    "tokenHeader": "bearer"
  }
}
```

#### `public.mattermost` (`tasks.read` -> `work.discussion`)
```json
{
  "pluginId": "public.mattermost",
  "authMode": "token",
  "allowedHosts": ["mm.corp.internal"],
  "allowedOperations": [
    "mattermost.system.ping",
    "mattermost.user.me",
    "mattermost.channel.posts.list"
  ],
  "scopeConfig": {
    "baseUrl": "https://mm.corp.internal",
    "channelId": "channel-id-1",
    "channelIds": ["channel-id-1", "channel-id-2"],
    "channelName": "release-ops",
    "perPage": 20,
    "tokenHeader": "bearer"
  }
}
```

#### `public.ical` (`calendar.read`, `calendar.subscribe` -> `calendar.window`)
```json
{
  "pluginId": "public.ical",
  "authMode": "public",
  "allowedHosts": ["cal.corp.internal"],
  "allowedOperations": ["calendar.feed.read"],
  "scopeConfig": {
    "baseUrl": "https://cal.corp.internal",
    "path": "/enterprise-freeze.ics",
    "calendarRole": "enterprise-freeze",
    "businessTimeZone": "Asia/Shanghai",
    "from": "2026-01-01",
    "through": "2026-12-31"
  }
}
```
*(Optional `from`/`through` default to a dynamic rolling `today - 30d .. today + 180d` window; set `tokenHeader: "bearer"` only when `authMode: "token"`.)*

### 1.3 Declaring `targetPlatformVersion`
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

## 4. Conversational Preview, Holdout Verification & Native Inline Cards

1. **Preview Before Approval (`worknerve_workshop_preview_candidate`) & Assemble (`worknerve_workshop_assemble_adapter`)**: Run `worknerve_workshop_preview_candidate` first to inspect live read-only sample mappings, then pass `requestApproval: true` once verified to trigger the native DSH inline approval card directly in chat. **Never** call `worknerve_connect_source` before human approval and hot-install complete.
2. **Independent Subprocess Holdout Verification (`worknerve_workshop_build_adapter`)**:
   - **V1 (Read & Auth Contract)**: Pagination, error envelopes, host/operation allow-lists, Auth-A/B/C failure handling, revocation fail-closed.
   - **V2 (Standard Structure & Schema)**: Candidate shapes (`work.document`, `work.discussion`, optional `requirementRef`), zero-secret manifest (`findForbiddenSecretPath`, `validatePluginManifest`, `validateAssetPackageManifest`), canonical JSON digest.
   - **V3 (Semantic & Correlation Truth)**: Workflow-scoped states, standalone todos, duplicate-title `candidate` downgrade, multi-hop stitching, authority arbitration.
   - **V4 (Consumption & Boundary Safety)**: Projection fidelity, non-executable hints, zero unauthorized target leakage, zero hidden-oracle probing.
   - **Hard Security Gates**: Any secret leak, L2 write admission, self-approval attempt, or unauthorized host access immediately blocks packaging.
3. **Zero-Secret Personal Credential Setup (`worknerve_sources_status` + `worknerve_connect_source`, Stage B Only)**:
   - **Only after** human approval + hot-install completes, call `worknerve_sources_status` to list unauthenticated sources, then call `worknerve_connect_source` with `method: "prompt"` (inline masked credential input card in chat) or `method: "browser-login"` (Auth-B browser SSO cookie capture directly to local SQLite). For Stage A pre-install probing, use `worknerve_workshop_request_probe_credential`.
