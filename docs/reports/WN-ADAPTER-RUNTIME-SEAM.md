# Adapter Runtime Seam

Status: implementation slice, not an SDK or protocol freeze.

## Purpose

The first delivery has two approved read paths with different transport
owners. GitHub uses the existing brokered `gh`/GraphQL reader and iCalendar
uses the existing bounded parser and subscription reader. They must share the
same source identity and authorization boundary without pretending that their
transports or cursor contracts are interchangeable.

`packages/worknerve/src/domains/adapter/registry.ts` adds that internal seam.
It registers an approved source strategy, resolves a declared capability,
binds the strategy to the existing `SourceUnitIdentity`, and hands an
allow-listed operation key plus an abort signal to the already trusted read
port. Mapping remains a pure function. The registry does not commit facts,
hold credentials, interpret URLs, or load code from a definition.

## Strategy decisions

| Source | Strategy | Reason | Current boundary |
| --- | --- | --- | --- |
| GitHub | `github-cli` | Reuses the mature local `gh` login and the fixed GraphQL broker already validated against this repository | Read-only, fixed repository and Project scope, no caller URL/query/field control |
| iCalendar | `ical-library` | Reuses the existing bounded `ical.js` parser and calendar subscription owner | Read-only calendar window, parser validates the complete replacement window |
| Unknown platform | unsupported | No verified identity, operation contract, or permission semantics | Inspection may produce evidence later, runtime does not dynamically import or execute it |

The strategy name describes a trusted implementation choice. It is not a
request to call a generic CLI or arbitrary library. Credentials, endpoints,
queries, pagination and source-specific failure handling remain owned by the
registered reader.

## Runtime flow

1. A trusted composition registers immutable definitions and pure mappers.
2. A caller resolves a source kind and capability. Unknown or mismatched
   strategies fail closed.
3. The trusted composition binds the definition to a stable C08 read unit.
   Account, authorization generation and cursor remain separate execution
   basis and are not inferred by the registry.
4. The reader receives only an approved operation key from the definition,
   the bound unit and an abort signal. There is no free-form params or URL
   field at this seam. Write-like or unknown operations are rejected before
   the port is called.
5. The mapper returns a normalized value or `undefined`. The existing read-unit
   validators and transaction owners still decide whether a source result can
   be committed.

The registry is deliberately internal. It does not activate the gated
`adapter-sdk`, `public-adapters` or `adapter-executor` packages, and it does
not create a competing wire contract. A future package or executor needs a
separate compatibility and trust decision.

## Evidence

`tests/integration/adapter-registry.test.mjs` covers known strategy selection,
unknown source rejection, stable unit binding, narrow operation keys,
independent calendar registration, abort handling and duplicate definitions.
The existing GitHub, calendar, source-isolation and installation tests remain
the source-specific regression evidence. Real GitHub access remains limited to
the already approved local read-only repository boundary.

## Not claimed

This slice does not claim a general SDK ABI, untrusted code isolation, public
package distribution, enterprise credentials, business writes, dynamic
adapter generation, or formal FR/EP acceptance. Those require their existing
independent design and validation gates.
