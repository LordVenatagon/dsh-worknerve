# Contracts

Canonical authority remains the [frozen rc.2 schema](../../reference/S1-RC02-05/schemas/protocol.json) and
[C08](../../docs/adapter/T02-INTEGRATION-CONTRACT.md). The package has no copied schema or new wire protocol.

The private Node export `@worknerve/contracts/protocol` provides `decodeCanonicalSnapshot` for the
rc.2 snapshot envelope. The built entry validates the original schema and binds namespace, workspace
and epoch to a context supplied by its trusted caller. Success is structural and contextual validation,
not an authorization grant or a check of extension registries, data semantics or C08 transaction rules.
For raw rc.2 snapshot JSON, pass the original string and trusted scope to `decodeBackendSnapshot`
from `@worknerve/dsh-plugin/backend`. It checks the original revision token, including
fractional values that would round to an integer during parsing. The structure codec
also checks the safe integer range. A parsed object cannot recover discarded precision.

The browser/client bundles do not include the codec or its runtime dependencies. Integration tests
exercise the built entry rather than compiling an independent copy of the codec.

## Delta entry (`@worknerve/contracts/delta`, #60)

The private Node-only `./delta` entry implements the approved C08 §4 / DD01 DP-01 contract for the
full nine-collection rc.2 Delta. It validates against the same frozen rc.2 schema and extension
registry assets (both admitted with pinned SHA-256 in `scripts/architecture-inputs.json`) and adds
no wire fields, protocol version, codec alias or copied schema.

- `encodeLogicalKey` / `logicalKeyOf` / `decodeLogicalKey` own the compact JSON string tuple keys
  for entities, relations, bindings, evidence, assertions, resolutions, events, capabilities and
  coverage. Only actual non-empty Unicode scalar strings are accepted, in fixed field order, with
  no normalization or numeric/null coercion. Historical nested/raw-ID keys fail closed; they cannot
  mix into the new stream.
- `decodeDelta` and `decodeAuthorizedSnapshot` parse raw string or UTF-8 bytes strictly: duplicate
  JSON properties, lone surrogates, invalid UTF-8, unsafe or rounded numbers, unknown fields and
  schema violations are rejected before any state change. A leading UTF-8 BOM (`EF BB BF`) is
  rejected as `invalid-json` identically for strings and bytes; it is never silently stripped.
  `date`/`date-time` formats use a strict RFC 3339 profile: year 0001–9999, valid Gregorian
  calendar dates/times, `T`/`t`/space separators, arbitrary one-or-more-digit fractional seconds
  kept without truncation or tail-zero trimming, and only `Z`/`z` or `±HH:MM` timezone offsets
  (strict `time-numoffset`, offset hours 00–23 and minutes 00–59). ISO-only `±HH`/`±HHMM`, second
  offsets, missing seconds/timezone, year 0000, leap second 60 and hour 24 fail closed. Instant
  ordering compares exact UTC seconds (BigInt) plus decimal fractions, never millisecond-rounded
  `Date.parse`; comparison is linear for long fractions such as thousands of leading zeros.
  This profile intentionally differs from Python 3.10 `fromisoformat` quirks: it accepts RFC
  3339-valid arbitrary fractional lengths and lowercase `z`/`t` that Python 3.10 rejects, and
  rejects permissive or non-RFC3339 forms Python 3.10 may accept (for example `+08:60`, `.Z`,
  `±HH`/`±HHMM`, second-level offsets, missing seconds or a missing timezone). A full differential
  against public `validate.py`/jsonschema `FormatChecker`/Python 3.13 is NOT RUN.
  `stageDeltaSnapshot`, `validateSnapshotSemantics` and
  `decideDeltaSubmission` provide the shared full-batch staging, reference/authority/event-arrival
  checks, authorization-first receipt/reset decision and exact byte digest
  (`worknerve.delta.submission/v1`) with deterministic receipt identity
  (`worknerve.delta.receipt/v1`). `stageDeltaSnapshot` is a trusted post-decode entry for already
  validated domain objects; do not pass hand-authored objects to it as a substitute for wire
  decoding. Untrusted bytes go through `decodeDelta`/`decodeAuthorizedSnapshot`,
  `decideDeltaSubmission`, or the SQLite owner below, which enforce strict parsing, digest and
  receipt rules.
- The entry is consumed by the narrow SQLite owner exposed as `createManagedWorkNerveRuntime({ deltaDatabasePath }).delta()`
  in `@worknerve/core/structure` / `@worknerve/dsh-plugin/backend`. Existing #61/#62/#64 Snapshot
  paths remain unchanged and do not depend on Delta; clients never import this Node entry.

## Opt-in authorized view Delta lifecycle (#65)

`@worknerve/contracts/view` additively defines `ViewClient.observeDelta?`, `ViewDeltaEvent`,
`ViewDeltaSnapshot`, `ViewDeltaFrame` and `ViewDeltaHandle`. Calling the optional method opts into
the authorized Delta lifecycle for the versioned `worknerve.rc02-requirements-view/v1` projection of
the complete rc.2 nine-collection Snapshot; existing `query` and `observe` keep their Snapshot and
invalidation/polling behavior and are the fallback when Delta is absent or initially unavailable.
The v1 projection maps `plannedDate` only from an explicit `schedule.revision.next` with
`kind: 'date'`; `instant`/interval/uncertain time values are treated as unprovable mapping
(fail closed/degrade), never guessed from an offset/Z/case/separator-dependent literal prefix.
A published `delta` frame always carries the complete visible result after one atomically validated
batch. Hidden/internal-only differences update the applied canonical revision silently and never
advance the visible `vs1:` version or emit an event. Invalidation/gap/conflict/overflow triggers an
authorized fresh Snapshot; revoke/generation/disconnect latch a permanent ViewClient-level fence
(both Delta and Snapshot paths, including lazy hubs and future observe calls) and clear controlled
state, and old handles/callbacks never revive. In the managed Delta assembly, an existing stream
whose subject grant is missing/inactive fails closed for new/old ViewClient query and both observe
paths instead of degrading to an older Snapshot; only a genuinely absent/uninitialized/failed Delta
binding may fall back. Every Delta frame also revalidates the trusted authorization revision before
decode and again before atomic commit; a resnapshot performs its final trusted revision read after
the final permission (`mayRead`/live) recheck and immediately before commit/emit, failing closed if
revoked/changed/missing/throwing. Client-level authorization watches are reference-counted across
Snapshot and Delta observers: registered for the first active observer, released on the last
cancel/close/failure, and re-registered lazily by a later observe. The wire codec/strict staging/receipt decision still live only in the
Node-only `./delta` entry and the managed SQLite owner; browser/client bundles only consume the pure
`ViewClient`/presentation store contract and never include Ajv, the codec or Node APIs.

## Workbench timeline projection (#68)

`ViewQueryResult` additively includes `WorkbenchTimelineResult` for the read-only
`workbench.timeline.read` capability. The trusted composition authorizes before projecting:
`ViewRequest.lifecycle` selects active (default) or completed requirements, while an explicit
`requirementId` may address a single authorized requirement including a completed one. Items
carry original/current date-only plans, committed reschedule occurrences with an optional zoned
`occurredAt` instant, named lifecycle nodes, authorized evidence and the explicit `nextNode`
(unique `state:'next'` node; otherwise `null`, never chosen by date). Missing dates/instants stay
absent and reduce quality (`partial`/`unknown` plus limitation codes); partial coverage is never
reported as a complete empty list. Timeline results are content-versioned (`tl1:`) and frozen;
hidden or unauthorized records/fields do not affect items, quality or version. Presentation
exports `formatBusinessZonedTime(instant, timeZone)` for business-zone rendering of instants;
planned dates are date-only and must not pass through a timezone conversion.

Lifecycle lists (`lifecycle` active/completed, no `requirementId`) accept an independent bounded
continuation contract (#68b): optional `pageSize`/`maxItems`/`continuation` select paged mode and
return additive `page: { hasMore, remainingBudget, continuation?, limitations }`. Timeline tokens
use their own `tlp1.` prefix and per-view registry (separate from #62 `rq1.` tokens); the purpose
binding is `workbench.timeline.read`. The token binds subject/scope/destination, normalized
lifecycle/pageSize/maxItems fingerprint, the full authorized timeline baseline (all ordered
items, version, coverage, limitations, authorization revision), TTL and remaining total budget.
Local safety bounds (not product SLAs) are default/max page size 50/100, default/max total items
500/1000, TTL 60s and 64 tokens per handle. Replaying a consumed token returns the identical
frozen page/successor without spending budget again; `maxItems` exhaustion returns
`limitations:['budget-exhausted']` without continuation. `filter`/`sort` and paging fields combined
with `requirementId` detail are `invalid-request`; unknown/tampered/cross-scope/expired/stale
tokens are `cursor-invalid`; a request with a mismatched pageSize/maxItems/lifecycle fingerprint is
rejected with `cursor-invalid` without consuming or revoking the original valid token/chain (the
original token remains usable); observed authorization loss fails closed as `unavailable` and
fences the whole timeline handle (paged and legacy list/detail alike; a fresh handle is required
after re-grant). Unpaged
timeline list/detail calls keep their previous shape without `page`.

The same `workbench.timeline.read` unpaged list/detail requests are supported by the additive
authorized Snapshot lifecycle (#68a): `ViewClient.observe({capability:'workbench.timeline.read',
lifecycle?, requirementId?}, observer)` delivers the complete authorized timeline projection with
the same version/basis semantics as #64, reuses the store head/watch invalidation path for the real
managed R-101 runtime, stays silent for hidden/unauthorized changes, closes revoked on observed
authorization loss and requires a fresh handle after re-grant. Paging fields and `filter`/`sort`
are rejected on observe; Delta transport is not wired for this capability.

## Dependency and build boundaries

- Development and test tools are declared as `devDependencies` and are not production bundle inputs.
- Shared contracts are build assets with known provenance; the frozen rc.2 schema is a shared contract,
  not a browser runtime dependency.
- Node and browser runtime inputs are classified by their owning entry. The owning package declares
  direct dependencies; Catalog and the frozen lockfile manage versions and transitive resolution.
- [Architecture input policy](../../scripts/architecture-inputs.json) specifies which runtime entry can
  consume which inputs. A Node consumer may use the public Node entry without separately declaring
  its vendors. Both source and actual build graphs are checked: the vendor stays owned by the public
  entry and cannot be imported directly by another consumer or bundled into a browser entry.
- Routine updates within an admitted class and owner use the existing dependency checks and CI.
  New usage must declare its owner and runtime category; changes that cross a runtime or authority
  boundary or alter enforcement require independent review. This does not authorize other production
  integrations or any change to GitHub rulesets.

Ajv's strictTypes authoring lint is disabled for the existing typeless refinements under `allOf`;
runtime validation and format checks are retained without coercion or field removal.
