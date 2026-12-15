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
  schema violations are rejected before any state change. `stageDeltaSnapshot`,
  `validateSnapshotSemantics` and `decideDeltaSubmission` provide the shared full-batch staging,
  reference/authority/event-arrival checks, authorization-first receipt/reset decision and exact
  byte digest (`worknerve.delta.submission/v1`) with deterministic receipt identity
  (`worknerve.delta.receipt/v1`).
- The entry is consumed by the narrow SQLite owner exposed as `createManagedWorkNerveRuntime({ deltaDatabasePath }).delta()`
  in `@worknerve/core/structure` / `@worknerve/dsh-plugin/backend`. Existing #61/#62/#64 Snapshot
  paths remain unchanged and do not depend on Delta; clients never import this Node entry.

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
