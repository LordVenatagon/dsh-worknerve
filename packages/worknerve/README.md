# WorkNerve trusted core

The trusted backend composes the [six domains and four kernels](../../docs/architecture/software/STRUCTURE.md)
through [one entry](src/composition/index.ts). The structure probe describes ownership.
Run the [foundation checks](../../docs/reports/WN-M01-FOUNDATION-COVERAGE.md) after a frozen install and build.

| Owner and entry | Usable today | Remaining responsibility |
| --- | --- | --- |
| [Composition](src/composition/index.ts), [runtime](src/runtime/index.ts) | Local trusted ports, generation fencing, Effect scope, reverse cleanup | Production host supervision and IPC |
| [Infrastructure](src/infrastructure/sqlite-foundation.ts) | WAL store and transactional diagnostic checks | Data and Transaction share the eventual business commit boundary |
| [Authorization](src/kernels/authorization/index.ts), [Context](src/domains/context/index.ts), [capabilities](src/capabilities/view-sessions.ts) | Per-record access, limited read projection, bounded local connections | Production proof, guard, transaction and delivery fences |
| Data, Transaction, Reactive under [kernels](src/kernels/) | Availability probes | Read-unit commit, receipt, journal and recovery |
| Adapter, Perception under [domains](src/domains/) | Availability probes | Authorized collection and deterministic evaluation |
| Integration, Evolution, Binding under [domains](src/domains/) | Availability probes | Approved installation, correction and host attribution |

Use `createManagedBackendRuntime` from the backend package for asynchronous finalizers.
Await `close()`. A synchronous runtime reports `unavailable` during pending cleanup.
Both prevent restart after a failed cleanup. With an explicitly supplied local
`databasePath`, `foundationChecks()` exposes only `record(run, batch)` and
`lookup(run, name)` for immutable diagnostic outcomes. Use a dedicated test file.
The handle expires on shutdown. Business reads still use the injected source.

Trusted local callers use `openView(subject)`. When `ports.authorizePeer` is configured,
only `connectView(peer)` can open a view. The trusted resolver verifies the opaque peer
and returns channel, subject, scope and destination on each check. The record policy
receives the scope and destination. Replace a channel on reconnect and call
`disconnect()` on unload. The default local limit is 64 pending queries per runtime
and 64 active peer channels, configurable with `maxPending`. Overflow returns
`unavailable` for a query and no handle for a new channel. This is a local bound,
not a production transport SLA.
