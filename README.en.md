<div align="center">

# DSH WorkNerve

**Open, adaptive business perception infrastructure for people and agents.**

[中文](README.md) | English

**[Open the interactive workbench](https://lordvenatagon.github.io/dsh-worknerve/)** · [Try it in DSH](packages/dsh-plugin/README.md#业务地图试用) · [Vision](docs/PRODUCT-VISION.md) · [Current software design](docs/architecture/software/README.md#j06) · [Engineering plan](docs/architecture/software/ENGINEERING.md) · [Documentation](docs/README.md)

</div>

**The customer data migration is due on December 17. Is it safe to ship on the 16th?** Open the [shared calendar](https://lordvenatagon.github.io/dsh-worknerve/#calendar), select **View migration tests**, then **See run 3**. Only one of four checks passed. Three receipts are still missing. Switch to **Retest** to follow the fix and the remaining release checks. Or open R-101 to see what the workbench and its linked session remember after two schedule changes in one day.

[![Shared time map on Dec 16. R-104 has one failed check, one blocked check and two stages on Dec 17.](docs/images/worknerve-calendar-en.png)](https://lordvenatagon.github.io/dsh-worknerve/)

## Explore a shared timeline

The workbench follows your system’s light or dark appearance and starts in Chinese or English based on browser language. Use the language icon in the header or **Map tools** on a phone to switch. Requirement names, tasks and evidence keep the language supplied by their source.

The calendar opens on your device’s local date. Select the clock in the footer to center on the current minute. At the closest zoom, ticks are five minutes apart. The demo uses synthetic records from December 2026. Select **As of 12/16** at the left of the date ruler to find the example, or use **Map tools** on a phone.

- **Start with your work.** The initial view prioritizes work you have in progress or need to act on. **My work** lists your assigned, unfinished tasks, including unscheduled work. The map rearranges its rows when you filter requirements.
- **Compare work on the same day.** On a wide screen, point to Dec 16 on the ruler. R-104’s 迁移测试 (migration tests) and R-101’s Implementation light up together. Point to 迁移测试 to compare Dec 13–16 across requirements. The bars have equal height and stay proportional to duration, even for a two-hour run. Overlapping stages use separate tracks.
- **Spot a problem.** Completed stages have a solid fill and a check when space allows. Teal marks the current stage, a light tint marks the next one, and later stages have an outline. Pause over 迁移测试 or focus it with `Tab` to see the failed consistency check and blocked rollback drill.
- **Combine layers.** Open **Layers** and choose **Tasks** and **Deliverables**. Each item counts once per requirement. Zoom out for groups or in for dated items. Select the count beside a requirement to find undated tasks too. Choose **Automatic detail** to restore the default. Layer selection changes map overlays. The stage timeline, date coordinates and access permissions are independent.
- **Open a stage.** Select a requirement name to see its full timeline, or select the 迁移测试 bar to go directly to that stage. `4/6` means stage four of six. Testing was planned for four days. It started on Dec 13 and has no recorded end. A bar shows a known interval, a start marker shows a known start with an unknown end, and a date marker shows a standalone date. The number on Dec 17 opens a choice of the two stages scheduled for that day.
- **Check a change.** Point to `12/24 → 12/26` next to R-101 to highlight the two-day shift. Select it for the change record. Switch to **Tasks & docs** to see tasks and deliverables on the same calendar.
- **Adjust the view.** Scroll to browse. In the overview, pinch or use `Ctrl` and the wheel to zoom. Reverse the gesture to restore the previous scale. Scroll on the ruler or press `[` and `]` to adjust time alone. Hold `Alt` while scrolling to change row density.
- **Return to the same place.** In a requirement, stage or task, hold `Ctrl` and scroll down once to go back one step along your path. Use **Back to map** to go straight to the overview. `Esc` can also restore the list you opened the item from. Use `−` or pinch in to reach the current item’s initial view, then press `−` again or pinch until **Release to go back** appears and release. To switch stages, drag horizontally past the time boundary until **Release to switch** appears.

## Try three scenarios

Times below use UTC+8. Event times follow your device’s time zone. Planned dates and delivery assessments use the source calendar. The ruler uses **Work** and **Off**. Project calendar entries take precedence over the mainland China holiday and adjusted workday schedule for 2026 and 2027. Select a date to check the source. Open a scenario below and use the bottom bar to advance. Switch scenarios or select the replay icon at the bottom right to start over.

| Scenario | Try this | What to look for |
| --- | --- | --- |
| [Shared calendar · 共享日历](https://lordvenatagon.github.io/dsh-worknerve/#calendar) | Open **My work** for Zhou Lan (周岚) and find the full regression task (全量回归). Return to the calendar, select **Get updates** and open R-103 in **Activity**. | Of 22 requirements, 16 are active. The first five unread items concern two requirements. R-103 moves from Dec 14 to Dec 30. Its overdue implementation milestone still needs attention. |
| [Two schedule changes · 两次改期](https://lordvenatagon.github.io/dsh-worknerve/#schedule) | Select **First change**. Open R-101 in **Activity** and expand **View reason**. Leave it open and select **Second change**, **Check session**, then **Read again**. | At 10:30 a later integration window moves delivery from Dec 18 to Dec 20. At 14:45 a rollback drill moves it to Dec 22. Verification stays on Dec 20. The session shows both changes together and reports no new changes on the next read. |
| [Migration retest · 迁移复测](https://lordvenatagon.github.io/dsh-worknerve/#migration) | Start on the third failed run of R-104. Select **Get updates**, **Get fix** and **Get retest**. Open **Release decision**, then the rollback drill (异常回退演练). | The first three runs are missing 128, 12 and 3 receipts. The fourth run passes for the Dec 16 build alone. Two earlier builds still fail. Only one of four release checks passes and the rollback environment lacks a full snapshot. |

<details>
<summary>Compare the schedule evidence and the retest history</summary>

The first record, `TRIAL-101-7`, still shows the Dec 20 plan. The second, `TRIAL-101-8`, moves the current delivery date to Dec 22. Use **Go to event time** to find the decision on the timeline and **Go to new plan** to find the date it set.

[![The first R-101 change stays open while the current delivery date updates to December 22](docs/images/worknerve-change-en.png)](https://lordvenatagon.github.io/dsh-worknerve/#schedule)

The fourth run appears alongside the third failure for the same build. Open the consistency report (一致性复测报告) and press `Esc` to return to the record.

[![The third R-104 run is missing three receipts. The fourth passes, but results still differ across builds.](docs/images/worknerve-retest-en.png)](https://lordvenatagon.github.io/dsh-worknerve/#migration)

</details>

**All demo data is synthetic.** The two-change scenario starts on Dec 15 with an independent source. The shared calendar and migration retest use a separate Dec 16 dataset in which R-101 has already moved four times and is due Dec 26.

The online demo uses the current NextGen workbench to replay authorized views and session summaries generated by the business core and SQLite at build time. Read status, revocation and reconnect actions affect only the demo. To observe automatic source updates, history across restarts and native session reads, open **Work map** (需求动态) in an authorized Windows installation of DSH Web. Follow the [source walkthrough](packages/dsh-plugin/README.md#等一次独立来源改期) and [session walkthrough](packages/dsh-plugin/README.md#session-changes). [User journey and limits](docs/PRODUCT-ROADMAP.md#dsh-first)

## What WorkNerve is

Enterprise requirements, code, build and test systems already exist, but people and agents still spend time reconstructing context, checking progress and connecting execution evidence. WorkNerve connects these systems into a traceable, authorized, evolving business understanding. Workbench is its human-facing observation space; DSH is the native host prioritized for the first major generation, while the business core remains independent.

WorkNerve is not a replacement for Jira, GitLab, Jenkins or DSH, nor merely a dashboard. Source systems retain authority over official business facts and access. Agent completion is not automatically requirement completion.

| Intended scenario | Intended WorkNerve capability |
| --- | --- |
| Schedule changes, failed deployment, blocked testing | Observe progress and relevant changes in context; preserve sources and unknowns |
| An agent starts a task | Explicit business binding and authorized objectives, constraints, knowledge and evidence |
| Different enterprise platforms, fields and processes | Reuse public adapters and enterprise knowledge extensions; verify mappings and refine them |
| An agent produces code, tests or deliverables | Link evidence to sessions, tasks and requirements without replacing formal acceptance |

## Product roadmap

**First delivery priority: Connected Perception.** In one enterprise with multiple authorized platforms, prioritize the requirement observation workspace, trusted integration, personal perception, business context, native DSH agent binding and feedback governance. Validate in real authorized settings.

**Later within the first major generation:** use feedback from the initial slice to design and build the complete task workspace, system-level adapters, dynamic tasks and workflows, agent collaboration and authorized actions. These are neither prerequisites for the initial slice nor completed features. Other hosts/agents and parallel multi-enterprise observation are deferred to second-generation evaluation.

See the [product roadmap](docs/PRODUCT-ROADMAP.md) for scope and non-goals, and [FR/P2](docs/FIRST-RELEASE-GATES.md) and the roadmap's EP gates for release and pilot acceptance.

## Software architecture

The current design uses **a trusted modular core with six domains and four shared kernels, one composition root, controlled extensions and native DSH integration**. Modular does not mean microservices. A separate trusted process is a preferred topology candidate requiring evidence. Models assist understanding and knowledge evolution, not individual routine acquisition, evaluation or delivery-eligibility decisions.

| Structure | Core responsibility |
| --- | --- |
| Adapter / Integration | Acquisition, mapping, artifacts and instances; execution output starts as untrusted candidates |
| Context / Perception | Authorized queries, evidence and projections; personal observations, impact and changes |
| Binding / Evolution | Native session binding and actual attribution; verified feedback, knowledge correction and validation |
| Data / Transaction | Facts, identity, relations, evidence and atomic commits |
| Authorization / Reactive | Trusted authorization, revocation and delivery boundaries; durable invalidation and recomputation |
| Presentation / DSH integration | Observation, interaction and host integration; no second fact or access authority |

The authoritative runtime diagram, dependency DAG, transaction sequences, interfaces and recovery design live in [J06](docs/architecture/software/README.md#j06) and the [DD-01–12 direct reading index](docs/architecture/software/README.md#领域与共享内核详细设计).

[Logical architecture and data flow](docs/architecture/README.en.md) · [Adapter planes](docs/architecture/en/04-adapter-planes.svg) · [Business semantics](docs/BUSINESS-SEMANTICS.md) · [Domain contracts](docs/README.md#2-理论专项)

### Dual-plugin DSH setup and Stage A → B → C onboarding

The Phase-1 enterprise Adapter foundation physically splits daily consumption from adapter authoring into two independent DSH plugins (see [ADR 0005](docs/adr/0005-enterprise-adapter-foundation-and-workshop.md) and [Frontend Cognitive Design Language](docs/FRONTEND-DESIGN-LANGUAGE.md)):

- **`@worknerve/dsh-plugin` (lean everyday workbench, `packages/dsh-plugin/dist/dsh`)**: powers the shared timeline map, unified Business Context session injection, cross-platform viewer identity alignment (`subject_viewer_identities`), pull-from-source installation and upgrades of zero-secret enterprise adapter packages (`@worknerve-enterprise/<slug>` from a local directory, Git repository or intranet npm registry), intranet self-signed CA (`NODE_EXTRA_CA_CERTS`) diagnostics and recovery, scrubbed anomaly feedback, and **topbar natural-language Personal Custom Layers** (preview and persist personal map overlays by source, entity kind or status into subject-isolated SQLite `personal_custom_layers` without installing the Workshop plugin; cleared atomically on revocation)—carrying zero authoring or compiler bloat.
- **`@worknerve/dsh-workshop-plugin` (optional headless workshop, `packages/dsh-plugin/dist/dsh-workshop`)**: ships zero `client.js` and zero custom GUI panels; dynamically activates the 9 `worknerve_workshop_*` tools, compact `< 400`-token workflow context and 6 deferred skills strictly inside SQLite-allowlisted trusted Workshop DSH workspaces (zero injection in ordinary code workspaces), supporting pure-CDP read-only probing, Repo-First Git zero-secret source trees, isolated subprocess Holdout validation and hot installation.
- **Stage A → B → C progressive flow**: **Stage A** (one-click entry into a trusted Workshop workspace for single-anchor, resumable 6-step conversational adapter setup, or direct opening of Space & Connection Governance to pull an existing team package from source) → **Stage B** (ready public sources collapse cleanly while multi-source manual logins stay anchored in place with no rug-pull transition) → **Stage C** (initial sync establishes a First-Sync Silent Baseline so historical backlog never floods unread counts; daily use settles into calm timeline observation, personal custom layers and native DSH session collaboration).

### Technology baseline

The foundation on main uses TypeScript, Node 26, SQLite / node:sqlite, and pnpm workspaces with a catalog. Nx builds the packages and Syncpack checks dependencies. The M1 slice uses Effect to manage runtime resources and React for browser and host rendering validation. Deployment topology and further host commitments remain subject to the current design and H1–5 acceptance gates.

See [STRUCTURE §12](docs/architecture/software/STRUCTURE.md) and [J04](docs/architecture/software/ENGINEERING.md) for versions, decision status and fallback conditions.

## Current progress

| Item | Status |
| --- | --- |
| Product direction and major software structure | Formal design baseline Accepted |
| DD-01–12 | Current volumes and direct index available; F1–F5 approved, remaining T-DoD open |
| Product source layout | Present on main: four private workspace packages, six domains, four kernels |
| M1 | [Stage accepted](https://github.com/LordVenatagon/dsh-worknerve/issues/50#issuecomment-7692754908) at `687653a` |
| M2 / M3 | The maintainer accepted the [synthetic R-101 slice](https://github.com/LordVenatagon/dsh-worknerve/issues/49#issuecomment-7719768586) and the [bounded synthetic M3 scope](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7733292129). Deferrals remain in effect. |
| Requirements workbench | In the [DSH Web business map](packages/dsh-plugin/README.md#业务地图试用), compare lifecycles, next milestones and delivery dates on a shared calendar. Open stages and tasks to check evidence. Follow a [migration retest](packages/dsh-plugin/README.md#从今天的工作判断能否发布) to the fix, deliverables and release dependencies. [Experience principles](docs/PRODUCT-ROADMAP.md#nextgen-product-principles) · [DD-09](docs/architecture/software/WORKBENCH.md#dd-09) · [P2 acceptance](docs/FIRST-RELEASE-GATES.md) |
| Read this project | [Local read-only GitHub connection](packages/dsh-plugin/README.md#github-local) in an isolated installed DSH workspace. Check Issues, sub-issues, Project dates and states, PRs and CI by commit. Use `--history` for older records. A linked native session can inspect a public PR that directly references its selected Issue. |
| Changes since the last response | [Revisit the same session](packages/dsh-plugin/README.md#session-changes) to see both schedule changes and their evidence. First reads, missing evidence and unchanged results are distinct. Each PR lookup has its own history. |
| Native sessions and task identity | [Try two synthetic sources](packages/dsh-plugin/README.md#task-trial) that both use TASK-209. Refresh them independently at a fixed requirement revision. Follow outages, recovery, absence, renames, replacement and reassignment on the map and in the same session. |
| Known platform onboarding | In an [offline native session](packages/dsh-plugin/README.md#workshop) in installed DSH, check the source, workflow and schedule field for three synthetic organizations. Complete the evidence and freeze the candidate for independent replay. Export the package and report. Only the existing Linden trial permit allows member installation. |
| Personal connections | [Try two isolated synthetic members](packages/dsh-plugin/README.md#cedar-trial) in installed DSH Web. Inspect and install the same change desk profile, grant access individually, compare schedule, attachment and calendar access, then exercise upgrade, rollback and reinstall. |
| Schedule correction | In an [isolated Cedar trial](packages/dsh-plugin/README.md#schedule-review), report an acceptance date mistaken for a delivery date. Verify the error, isolate the old interpretation, approve a local correction and resume reading. Check the single actual schedule change in the workspace and the original linked session. |
| Package handoff exercise | Check a [new combination for a known platform](packages/dsh-plugin/README.md#package-trial) against a held-out sample. Two members install the same data package and grant access separately. Verify the schedule change and audit reference in the DSH workspace and linked native sessions. Local synthetic data only, with no production approval. |
| Enterprise Adapter foundation & headless workshop (Phase-1) | Open `@worknerve/contracts/adapter-sdk` contract, physical split into lean `@worknerve/dsh-plugin` + optional headless workspace-scoped `@worknerve/dsh-workshop-plugin`, Repo-First Git zero-secret source tree and pull-from-source upgrades, Stage A→B→C UX and topbar natural-language personal layers verified in local simulations and isolated DSH Web host E2E runs. [ADR 0005](docs/adr/0005-enterprise-adapter-foundation-and-workshop.md) · [Frontend design language](docs/FRONTEND-DESIGN-LANGUAGE.md) |
| DSH host | The #50 evidence covers a standalone browser with synthetic A/B data and assembly, authenticated reads and unload on a real DSH Web host with a synthetic fixture. Electron-specific validation was approved for deferral and has not run. [Verification record](docs/reports/WN-M01-FOUNDATION-COVERAGE.md) |
| Platform SDK / executor and enterprise integration | Their existing authorization and acceptance gates apply |
| Release | Unreleased; #10 remains an independent acceptance track |

[J04/J05](docs/architecture/software/ENGINEERING.md) and [J06](docs/architecture/software/README.md#j06) define dependencies and acceptance criteria. Order work by the dependencies of the complete business flow. M4, live connections and release retain their own authorization requirements.

## Repository layout

Actual directories on main, not a speculative layout.

```text
packages/
  contracts/          Shared contracts, NextGen views and open adapter-sdk contract
  worknerve/src/      Trusted business core
    kernels/          data, transaction, authorization, reactive
    domains/          adapter, context, perception, binding,
                      integration, evolution
    capabilities/     Controlled capability entry
    composition/      Unified composition
    runtime/          Runtime lifecycle
    infrastructure/   Infrastructure boundary
  presentation/       Presentation
  dsh-plugin/         Dual-plugin DSH integration (builds dist/dsh and dist/dsh-workshop)
    skills/           6 deferred workshop skills bundled only into dist/dsh-workshop
    src/backend/
    src/client/
  adapter-sdk/        Gated boundary, not active
  adapter-executor/   Gated boundary, not active
  public-adapters/    Gated boundary, not active
tests/                New structure, integration and host assembly tests
docs/                 Current design, domain contracts, ADRs and governance
verification/legacy/ Historical verification and independent oracles
reference/            Candidate protocol and reference verification
baseline/             Frozen baselines and prototype
```

[Product source](packages/) · [Tests](tests/) · [Root toolchain](package.json) · [Workspace](pnpm-workspace.yaml) · [Asset maintenance and historical archive access](docs/README.md#5-仓库资产与证据维护)

## Development and contributing

Clone the repository:

```sh
git clone https://github.com/LordVenatagon/dsh-worknerve.git
cd dsh-worknerve
```

From the repository root, use Node 26.15.0 and pnpm 12.27.0 to reproduce the Windows CI foundation checks. Install from the committed lockfile and build first to generate the package outputs the tests use. [Root toolchain](package.json) · [Lockfile](pnpm-lock.yaml)

```sh
pnpm install --frozen-lockfile
pnpm check:deps
pnpm typecheck
pnpm build --skip-nx-cache
pnpm test
node tests/harness/main.mjs
```

After building, generate the same single-file demo used by Pages and exercise the desktop and mobile layouts in an installed headless Chrome. Choose an empty or new output directory. The resulting `index.html` also opens directly.

```sh
node scripts/pages/build.mjs dist/pages
node tests/pages/verify.mjs dist/pages/index.html
```

The [Pages workflow](.github/workflows/pages.yml) rebuilds the demo when changes to its inputs or product sources land on main. It deploys to the same URL after browser checks pass. The separate R-101 foundation harness remains available through `pnpm dev:browser`.

After building, run the Phase-1 enterprise Adapter capability, multi-user isolation and workspace-scoped Workshop integration suites, or exercise the full dual-plugin Stage A→B→C simulation against an isolated temporary `DSH_HOME` on an authorized local DSH Web installation (cleans up temporary state automatically without touching daily profiles):

```sh
pnpm test:integration
node --test tests/integration/workshop-workspace-scope.test.mjs tests/integration/phase1-enterprise-capabilities.test.mjs tests/integration/phase1-multiuser-and-recovery.test.mjs
```

```powershell
$env:WORKNERVE_DSH_DESKTOP_ROOT = "<path-to-authorized-dsh-desktop>"
node tests/host/dsh-day1-complete-e2e.mjs
node tests/host/dsh-phase1-ux-flows-e2e.mjs
```

These checks cover the repository's synthetic foundation scenarios and local simulated enterprise topologies. Real DSH host probes require separate authorization and a suitable environment. Release, production integration and sealed #10 acceptance follow their existing gates. [DSH probe entry points](packages/dsh-plugin/README.md)

**Engineering reading order:** [Product roadmap](docs/PRODUCT-ROADMAP.md) → [J06 current design](docs/architecture/software/README.md#j06) → relevant DD/domain contracts → [J04/J05 engineering and acceptance](docs/architecture/software/ENGINEERING.md) → [AGENTS](AGENTS.md), [GOV](docs/DEVELOPMENT-GOVERNANCE.md) and actual authorized [issues](https://github.com/LordVenatagon/dsh-worknerve/issues). Reading all historical discussions is not required.

The stage owner chooses implementation, a handover experiment or an integration check based on what the intended user still needs. An independent verifier exercises the supported entry against the original objective. The maintainer decides material trade-offs and stage exit. After a frozen install and build, run `pnpm test:handover` to reproduce the synthetic M1 consumer checks. See the [governance rules](docs/DEVELOPMENT-GOVERNANCE.md#31-阶段授权双循环与有界-pr-协作gov-001) and [handover evidence](docs/reports/WN-M01-FOUNDATION-COVERAGE.md#2026-12-12--主线合成接手复跑).

## Historical assets and research

[Preserve commitments and improve the design](docs/DEVELOPMENT-GOVERNANCE.md#design-intent). Compare outcomes in actual use. Atlas, SIM03/04 and reference implementations provide comparisons. Original oracles remain independent checks on behavior. The new architecture still needs its own validation. Canonical Protocol 1.0.0-rc.2 remains the sole current candidate protocol, not formally frozen; do not create a competing schema.

[Candidate protocol](reference/S1-RC02-05/) · [Historical SIM03/04](verification/legacy/sim03-04/README.md) · [Pinned reproduction checkout](https://github.com/LordVenatagon/dsh-worknerve/tree/e8a00f1a1974cf487de151bd20bf9b2c45d79023) · [Prior full introduction and reference regression instructions](https://github.com/LordVenatagon/dsh-worknerve/blob/1a7702656b3b3419ecaa377347fb95896bd50783/README.en.md) · [Market and technology research](docs/research/market/README.md)

[Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) · [Apache-2.0 License](LICENSE)

## Security and licensing

The project is licensed under the [Apache License 2.0](LICENSE) for original and validly contributed material the project has the right to license. Third-party materials retain their applicable terms; historical materials with unverified rights are not automatically relicensed. See [CONTRIBUTING](CONTRIBUTING.md) for scope and outstanding rights checks. No formal product release is claimed. Do not commit enterprise private data, internal endpoints, credentials, enterprise-specific skills or private adaptation artifacts. Enterprise adaptation projects are independently maintained and individual access remains independent. Real enterprise access, writes, external data transfer and publication require separate authorization.

[Development governance](docs/DEVELOPMENT-GOVERNANCE.md) · [Project self-hosting](docs/SELF-HOSTING.md) · [Historical asset integrity](docs/README.md#5-仓库资产与证据维护)
