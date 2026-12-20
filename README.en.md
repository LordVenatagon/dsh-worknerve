<div align="center">

# DSH WorkNerve

**Open, adaptive business perception infrastructure for people and agents.**

Connect. Understand. Perceive. Collaborate.

[中文](README.md) | English

[Vision](docs/PRODUCT-VISION.md) · [Current software design](docs/architecture/software/README.md#j06) · [Engineering plan](docs/architecture/software/ENGINEERING.md) · [Documentation](docs/README.md) · [Atlas prototype demo](https://lordvenatagon.github.io/dsh-worknerve/)

</div>

> **Our first goal is to carry a schedule change from its source through to DSH.** The core processes and persists the plan and its history. Authorized users can check the change and its evidence in the shared calendar and requirement details. Backend work can come first. [User journey and limits](docs/PRODUCT-ROADMAP.md#dsh-first)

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

### Technology baseline

The foundation on main uses TypeScript, Node 26, SQLite / node:sqlite, and pnpm workspaces with a catalog. Nx builds the packages and Syncpack checks dependencies. The M1 slice uses Effect to manage runtime resources and React for browser and host rendering validation. Deployment topology and further host commitments remain subject to the current design and H1–5 acceptance gates.

See [STRUCTURE §12](docs/architecture/software/STRUCTURE.md) and [J04](docs/architecture/software/ENGINEERING.md) for versions, decision status and fallback conditions.

## Workbench · Atlas

[Explore the historical Atlas 4.5.6 full-motion prototype](https://lordvenatagon.github.io/dsh-worknerve/)

![Atlas 4.5.6 interaction prototype with synthetic data](baseline/DSH-Handoff-4.5.6/references/DSH-Atlas456-Baseline.png)

Atlas is a prototype. The next iteration aims to make changes easier to spot, their impact easier to judge and supporting evidence easier to find. The demo uses synthetic data and enables sustained attention by default. The production product may redesign visuals, layouts, gestures, motion and rendering, while retaining the map-like observation space, time dimension, business levels, in-place change perception and spatial continuity. No reduction in capability or experience is allowed.

[Current experience replacement principles](docs/PRODUCT-ROADMAP.md#atlas-产品体验基线的替代原则accepted2026-12-09) · [DD-09](docs/architecture/software/WORKBENCH.md#dd-09) · [Original P2 acceptance](docs/FIRST-RELEASE-GATES.md). The frozen original remains read-only.

## Current progress

| Item | Status |
| --- | --- |
| Product direction and major software structure | Formal design baseline Accepted |
| DD-01–12 | Current volumes and direct index available; F1–F5 approved, remaining T-DoD open |
| Product source layout | Present on main: four private workspace packages, six domains, four kernels |
| M1 | [Stage accepted](https://github.com/LordVenatagon/dsh-worknerve/issues/50#issuecomment-7692754908) at `687653a` |
| M2 / M3 | The maintainer accepted the [synthetic R-101 slice](https://github.com/LordVenatagon/dsh-worknerve/issues/49#issuecomment-7719768586) and the [bounded synthetic M3 scope](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7733292129). Deferrals remain in effect. |
| Usability | [#111](https://github.com/LordVenatagon/dsh-worknerve/pull/111) enabled a synthetic trial in a temporary DSH Web profile. Its side panel showed schedule changes but fell short of the [shared timeline interactions](docs/PRODUCT-ROADMAP.md#dsh-first). [Trial instructions](packages/dsh-plugin/README.md) |
| Read this project | [Local read-only GitHub connection](packages/dsh-plugin/README.md#github-local) in an isolated installed DSH workspace. Check Issues, sub-issues, Project dates and states, PRs and CI by commit. Use `--history` for older records. A linked native session can inspect a public PR that directly references its selected Issue. |
| Changes since the last response | [Revisit the same session](packages/dsh-plugin/README.md#session-changes) to see both schedule changes and their evidence. First reads, missing evidence and unchanged results are distinct. Each PR lookup has its own history. |
| Native sessions and task identity | [Try two synthetic sources](packages/dsh-plugin/README.md#task-trial) that both use TASK-209. Refresh them independently at a fixed requirement revision. Follow outages, recovery, absence, renames, replacement and reassignment on the map and in the same session. |
| Known platform onboarding | In an [offline native session](packages/dsh-plugin/README.md#workshop) in installed DSH, check the source, workflow and schedule field for three synthetic organizations. Complete the evidence and freeze the candidate for independent replay. Export the package and report. Only the existing Linden trial permit allows member installation. |
| Personal connections | [Try two isolated synthetic members](packages/dsh-plugin/README.md#cedar-trial) in installed DSH Web. Inspect and install the same change desk profile, grant access individually, compare schedule, attachment and calendar access, then exercise upgrade, rollback and reinstall. |
| Schedule correction | In an [isolated Cedar trial](packages/dsh-plugin/README.md#schedule-review), report an acceptance date mistaken for a delivery date. Verify the error, isolate the old interpretation, approve a local correction and resume reading. Check the single actual schedule change in the workspace and the original linked session. |
| Package handoff exercise | Check a [new combination for a known platform](packages/dsh-plugin/README.md#package-trial) against a held-out sample. Two members install the same data package and grant access separately. Verify the schedule change and audit reference in the DSH workspace and linked native sessions. Local synthetic data only, with no production approval. |
| DSH host | The #50 evidence covers a standalone browser with synthetic A/B data and assembly, authenticated reads and unload on a real DSH Web host with a synthetic fixture. Electron-specific validation was approved for deferral and has not run. [Verification record](docs/reports/WN-M01-FOUNDATION-COVERAGE.md) |
| Platform SDK / executor and enterprise integration | Their existing authorization and acceptance gates apply |
| Release | Unreleased; #10 remains an independent acceptance track |

[J04/J05](docs/architecture/software/ENGINEERING.md) and [J06](docs/architecture/software/README.md#j06) define dependencies and acceptance criteria. Order work by the dependencies of the complete business flow. M4, live connections and release retain their own authorization requirements.

## Repository layout

Actual directories on main, not a speculative layout.

```text
packages/
  contracts/          Shared contracts; developer probe type today
  worknerve/src/      Trusted business core
    kernels/          data, transaction, authorization, reactive
    domains/          adapter, context, perception, binding,
                      integration, evolution
    capabilities/     Controlled capability entry
    composition/      Unified composition
    runtime/          Runtime lifecycle
    infrastructure/   Infrastructure boundary
  presentation/       Presentation
  dsh-plugin/src/     DSH integration
    backend/
    client/
  adapter-sdk/        Gated boundary, not active
  adapter-executor/   Gated boundary, not active
  public-adapters/    Gated boundary, not active
tests/                New structure and assembly tests
docs/                 Current design, domain contracts and governance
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

After building, run `pnpm dev:browser`, open `http://127.0.0.1:4177/`, select “读取需求” and expand the evidence for R-101’s two schedule changes. This exercises only the standalone synthetic page.

These checks cover the repository's synthetic foundation scenarios. Real DSH host probes require separate authorization and a suitable environment. Release, production integration and sealed #10 acceptance follow their existing gates. [DSH probe entry points](packages/dsh-plugin/README.md)

**Engineering reading order:** [Product roadmap](docs/PRODUCT-ROADMAP.md) → [J06 current design](docs/architecture/software/README.md#j06) → relevant DD/domain contracts → [J04/J05 engineering and acceptance](docs/architecture/software/ENGINEERING.md) → [AGENTS](AGENTS.md), [GOV](docs/DEVELOPMENT-GOVERNANCE.md) and actual authorized [issues](https://github.com/LordVenatagon/dsh-worknerve/issues). Reading all historical discussions is not required.

The stage owner chooses implementation, a handover experiment or an integration check based on what the intended user still needs. An independent verifier exercises the supported entry against the original objective. The maintainer decides material trade-offs and stage exit. After a frozen install and build, run `pnpm test:handover` to reproduce the synthetic M1 consumer checks. See the [governance rules](docs/DEVELOPMENT-GOVERNANCE.md#31-阶段授权双循环与有界-pr-协作gov-001) and [handover evidence](docs/reports/WN-M01-FOUNDATION-COVERAGE.md#2026-12-12--主线合成接手复跑).

## Historical assets and research

[Preserve commitments and improve the design](docs/DEVELOPMENT-GOVERNANCE.md#design-intent). Compare outcomes in actual use. Atlas, SIM03/04 and reference implementations provide comparisons. Original oracles remain independent checks on behavior. The new architecture still needs its own validation. Canonical Protocol 1.0.0-rc.2 remains the sole current candidate protocol, not formally frozen; do not create a competing schema.

[Candidate protocol](reference/S1-RC02-05/) · [Historical SIM03/04](verification/legacy/sim03-04/README.md) · [Pinned reproduction checkout](https://github.com/LordVenatagon/dsh-worknerve/tree/e8a00f1a1974cf487de151bd20bf9b2c45d79023) · [Prior full introduction and reference regression instructions](https://github.com/LordVenatagon/dsh-worknerve/blob/1a7702656b3b3419ecaa377347fb95896bd50783/README.en.md) · [Market and technology research](docs/research/market/README.md)

[Contributing](CONTRIBUTING.md) · [Security policy](SECURITY.md) · [Apache-2.0 License](LICENSE)

## Security and licensing

The project is licensed under the [Apache License 2.0](LICENSE) for original and validly contributed material the project has the right to license. Third-party materials retain their applicable terms; historical materials with unverified rights are not automatically relicensed. See [CONTRIBUTING](CONTRIBUTING.md) for scope and outstanding rights checks. No formal product release is claimed. Do not commit enterprise private data, internal endpoints, credentials, enterprise-specific skills or private adaptation artifacts. Enterprise adaptation projects are independently maintained and individual access remains independent. Real enterprise access, writes, external data transfer and publication require separate authorization.

[Development governance](docs/DEVELOPMENT-GOVERNANCE.md) · [Project self-hosting](docs/SELF-HOSTING.md) · [Historical asset integrity](docs/README.md#5-仓库资产与证据维护)
