# DSH integration

The private workspace package `@worknerve/dsh-plugin` has separate ESM entry points. `@worknerve/dsh-plugin/backend` assembles the local runtime and exposes the structure probe and snapshot decoder through the public core entry point. `@worknerve/dsh-plugin/client` uses contracts and presentation to render requirement views. Run the [root workspace checks](../../README.en.md) to install from the committed lockfile and build the package outputs before testing.

The host probes live in [`tests/host`](../../tests/host/). From the workspace root, run them after building and set `WORKNERVE_DSH_DESKTOP_ROOT` to a separately authorized Windows DSH installation. `pnpm test:host` exercises backend loading and cleanup. `pnpm test:host:client` assembles a temporary test plugin for DSH Web and drives the Web UI in Chrome. Both probes use synthetic fixtures.

The #50 record for DSH Web 0.2.2-rc.5 covers frontend and backend loading, authenticated fixture reads, anonymous denial and unload. Electron-specific validation was approved for deferral and has not run. Host identity binding, IPC, production registration, execution and delivery follow H1/H2 and J02-G. [Host verification record](../../docs/reports/WN-M01-FOUNDATION-COVERAGE.md)
