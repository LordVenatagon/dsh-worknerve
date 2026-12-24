# Browser Exploration (L0–L2), Offline Sanitization & Grouped Domain Questions

Detailed operating reference for `worknerve-platform-inspector` (ADR-0005 & DD-08 §2.2–2.3).

## 1. Business-Goal-Driven Observation Priority

Always choose the next permitted observation in strict priority order:

1. **Security & authorization preconditions**: Verify current account identity, allowed host scope, and read-only boundary.
2. **Identity & read contract**: Confirm stable external IDs, pagination token/next-page mechanics, and error envelopes (`401`/`403`/`429`).
3. **Blocking target semantics**: Resolve fields that directly gate the requested capability (e.g., requirement completion state, planned date, standalone todo flag).
4. **Minimum disambiguating probe**: Pick the single smallest read observation that rules out multiple competing interpretations.
5. **Optional enrichment**: Only after core target capabilities are provable.

| Consumption Goal | Minimum Provable Semantics | Fallback When Missing |
| --- | --- | --- |
| Active requirements | Stable `externalId`, workflow-scoped formal state & completion, authorized scope | Keep `completion: 'unknown'`; report partial coverage |
| Standalone & linked tasks | First-class `work.task` with optional `requirementRef` and `taskType` | Preserve standalone todo without fabricating a parent requirement |
| My responsibility | Verified current account ref, stable person ID, explicit role (`owner` vs `developer`) | Never match by display name alone; allow explicit local watch |
| Schedule & calendars | Explicit planned/actual distinction, `businessTimeZone`, calendar role | Express only verified date semantics; never guess original plan |
| Code & delivery lineage | Repository, branch, commit SHA, MR merge SHAs, Jenkins job/build params | Emit raw `LinkHint` clues only; mark unlinked or `candidate` |

## 2. Auth-A / Auth-B / Auth-C Detection & Local Boundary

- **`Auth-A` (`token`)**: Standard personal PAT, API token, local CLI login (e.g. `gh` verified read-only without installing/managing CLI binaries), or token-bearing personal calendar URL.
- **`Auth-B` (`browser-session`)**: Used for self-built enterprise platforms lacking PATs.
  - Capture the authenticated browser session cookie **only** through the explicit local Credential Broker callback (`browser-session` mode with `expiresAt`).
  - On expiration or `401`, fail closed (`unauthenticated`) and ask the user to re-authenticate in their authorized browser.
  - **Never** bypass MFA, automate credential stuffing, persist cookies in shared repo/artifacts, print them to logs, or pass them into model context.
- **`Auth-C` (`public`)**: Unauthenticated public or intranet read-only mirror (such as statutory holiday `.ics` feeds).

## 3. Real Authorized Browser Exploration Tiers (L0 -> L1 -> L2)

### Tier L0 — Passive Observation (`L0-passive`)
- User navigates normally in an authorized browser across list, detail, filter, and next-page views.
- Capture network exchanges and DOM text/label clues passively without triggering extra requests.
- Automatically sanitize every captured exchange before storing or exposing it to the Agent.
- Extract candidate read endpoints, pagination patterns, response field paths, and visible UI labels (e.g., status badges, workflow tags, column headers).

### Tier L1 — Allow-Listed Read-Only Probes (`L1-read-probe`)
- Permitted **only** for endpoints already observed in L0 and classified as read-only queries.
- **Explicit HTTP `POST` query support**: Self-built enterprise platforms routinely use `POST` for search/list queries (e.g., `POST /api/req/query`, `POST /api/todo/list`). Allow these in L1 when L0 evidence confirms query semantics (paging, filter payload, idempotent list/detail return), and declare them in `OperationDeclaration` with `method: 'POST'` and `readOnly: true`.
- Verify pagination continuity, empty-page handling, and server error codes within strict host/operation allow-lists (`allowedHosts`, `allowedOperations`) and turn budgets.

### Tier L2 — Write Guard Interception (`L2-write-guard`)
- Any mutation (`PUT`, `PATCH`, `DELETE`), state-changing `POST` (e.g., approve, transition, create, submit, deploy, update), or endpoint with unknown side effects is **intercepted and blocked by default**.
- If human confirmation is ever requested to inspect an ambiguous endpoint boundary, pause explicitly; even if inspected interactively, **L2 endpoints MUST NEVER be admitted into any `readOnly: true` sync manifest or `OperationDeclaration[]`**.

## 4. Offline Sanitized Observation Bundle (Dual-Network / Air-Gapped Intranets)

When the enterprise intranet is air-gapped or disallows model access:

1. Run L0/L1 authorized browser capture locally inside the intranet.
2. Export a `SanitizedObservationBundle` that strictly strips:
   - Sensitive HTTP headers: `Cookie`, `Set-Cookie`, `Authorization`, `PRIVATE-TOKEN`, `X-Api-Key`, `Proxy-Authorization`.
   - Secret query parameters (tokens, keys, passwords, signatures) and embedded URL credentials.
   - Secret JSON keys checked recursively via `findForbiddenSecretPath` from `@worknerve/contracts/adapter-sdk`.
   - Raw private business payloads where only structural schemas, value-type shapes, enum samples, pagination hints, and DOM label clues are needed.
3. Verify the exported bundle passes zero-secret checks before transferring it to the external network for draft adapter generation.
4. Carry the generated draft back into the intranet for host rebinding, real `check()` probing, holdout verification, and external SHA-256 digest approval.

## 5. Grouped Domain Question Format

Do not ask one scattered question per field. Group unresolved domain decisions by topic, and include for each item:
- **Observed source evidence**: Exact endpoint/field/UI label observed (sanitized).
- **Competing interpretations**: At least 2 concrete business interpretations (or `unknown`).
- **Affected capability**: Which user goal/capability depends on the decision.
- **Minimal human check**: Fastest way for the domain owner to confirm.

### Four Mandatory Check Areas

1. **Status & Phase Semantics**:
   - Check whether identical status codes (e.g. `status=30`) mean different things across workflows/types.
   - Confirm formal completion authority; explicitly verify that `delivery.build` or `delivery.deployment` `succeeded` never marks a requirement or task complete.
2. **Date & Calendar Semantics**:
   - Distinguish `plannedDate` (current plan), `actualDate` (verified completion), and forecast/deadline fields; never backfill missing historical baselines.
   - Confirm `businessTimeZone` and whether statutory holidays, enterprise workday adjustments, and freeze windows apply.
3. **Standalone Todo vs Linked Task & Privacy**:
   - Confirm how standalone todos (no requirement parent, `requirementRef` omitted) differ from requirement-linked tasks (`taskType`, separate board/API).
   - Confirm behavior when a task references a requirement the current user cannot view: preserve the task and raw clue without fabricating a requirement or leaking restricted-target existence.
4. **Multi-Hop Cross-Platform Clues**:
   - Identify how branches, commit messages, MR titles/merge SHAs, and Jenkins build parameters reference requirement or task display IDs (e.g. `Jenkins build -> GitLab branch/MR/commit -> task -> requirement`).
   - Confirm that ambiguous/duplicate title matches downgrade to `candidate` for human confirmation while unique verified IDs resolve to `confirmed` with evidence refs.
