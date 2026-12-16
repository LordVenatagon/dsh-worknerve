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

## Recovery-aware restore admission (#71 follow-up)

Recovery enforcement is an explicit, additive opt-in for the managed runtime:

```ts
const runtime = createManagedBackendRuntime({
  r101DatabasePath, req050DatabasePath,
  recovery: { mode: 'fail-closed' }
});
await runtime.start();                 // starts persisted blocked/closed
runtime.recovery().state();            // { enabled, status, recoveryIncarnation, continuity, recoveryClaim, delivery, ... }
runtime.recovery().admit(input);       // evaluateRecoveryGate(input) + persist fence/incarnation + owner fencing
```

Without `recovery`, an ordinary never-recovery-marked legacy database behaves as before.
However, if either database carries any durable recovery marker (`R-101 recovery_state`
row, `REQ-050 recovery_fence` / `recovery_fenced_intent` row, or a `recovery-*`
cancelled reminder/due reason), the legacy runtime refuses to start (`start()` returns
`unavailable`, no R-101/REQ-050/view facade is exposed) and does not clear the marker;
while refused its `recovery().state()` reports `{enabled:false, status:'unavailable',
admission:'closed', delivery:'closed', realtime:false, recoveryClaim:'unverified',
reason:'recovery-marked-requires-recovery-mode'}` rather than claiming a live legacy
path (a generic legacy acquisition failure reports `reason:'legacy-runtime-unavailable'`);
the refusal marker is cleared when a later start on the same runtime succeeds (for
example after a transient external lock is released), so `state()` returns to
`{status:'legacy', delivery:'legacy', realtime:true}` for the now-working legacy path;
opening those databases again requires recovery-aware mode plus a fresh explicit
`admit`. A legacy backup that was never recovery-marked has no marker to detect and is
still governed only by the legacy opt-out residual (no trusted anchor). With
`recovery: { mode: 'fail-closed' }` both database paths are required. **Every recovery-aware `start()` / restart** persists
`blocked` under a new recovery incarnation and does not reconstruct previous fresh
reconfirmations or grants; the host must call `admit` again with valid current trusted
inputs. Backup-resident integrity/marker/grant/approval evidence is never trusted.
Continuity `unknown` plus valid reconfirmations opens only
`fresh-baseline-only` (`recoveryClaim: 'unverified'`, `delivery: 'closed'`,
`realtime: false`) for the reconfirmed subject+scope pairs. Broken/conflicting evidence,
forged/non-fresh/empty-scope reconfirmations and missing reconfirmations stay blocked.

While blocked, views/query/observe/observeDelta/Snapshot/Delta, R-101 reads/writes and
REQ-050/risk reads and commands fail closed; existing views, sources, and all long-lived
`r101()`/`req050()`/`risk()` facades captured under a previous incarnation are
immediately fenced (including `snapshotHead`, `revoke`, `grant`, `setConnectivity`).
`r101Perception()` and `req050Perception()` are also admission-checked on every call
through the DB-backed fresh/scope predicates, so a superseded instance cannot read a
newer fresh generation's perception projections; they return only `{status:'unavailable'}`.
Admission rotates R-101 authorization generations/revokes old handles and resets
REQ-050 source grants and partition generations to the reconfirmed `REQ-050` scope only.
Inside fresh-baseline-only, explicit `r101().revoke(subject)` or `req050().revoke(...)`
immediately denies the subject/scope and withdraws it from persisted recovery
reconfirmations; direct `r101().grant`/`req050().grant` are disabled in recovery-aware
mode so a revoke cannot be undone without a new explicit `admit(input)` whose current
reconfirmation includes that subject+scope. Restart still returns blocked with no old
grants or reconfirmations restored. When the last reconfirmation is withdrawn, the
runtime and both SQLite owners (`recovery_state` and `recovery_fence`) are downgraded to
persisted `blocked`/`closed` with a new incarnation; no `fresh-baseline-only` plus empty
reconfirmation window survives, and all subject/global operations (including
`snapshotHead` and `setConnectivity`) are unavailable until a new explicit `admit`.
Old pending/claimed reminders are durably cancelled with `recovery-*` reasons, old
scheduled dues with `recovery-delivery-closed`, old accepted reminders stay accepted as
history-only and are refused by `claim`/`accept`; projections hide fenced old intents,
`history()` remains readable, and new explicit business events/evaluations under the new
basis can create new reminders normally. The pure policy lives in
`src/kernels/data/recovery-gate.ts` and is re-exported by `@worknerve/core/structure` and
`@worknerve/dsh-plugin/backend`. It does not authenticate current trusted inputs, does
not prove rollback resistance and is not a production recovery plan. The R-101 write
lock is preflighted before either owner is touched, so a held `BEGIN IMMEDIATE` lock
yields closed/unavailable without partial owner state; a second recovery-aware start
supersedes the first instance's fresh state in SQLite and fences its long-lived facades
and both perception entry points.
Single-writer, in-process assumptions remain; cross-process full concurrency, disk-full,
true power loss, hardware faults and Windows ACL are not validated by this slice.
