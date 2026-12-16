# Contributing / 贡献指南

Use the [stage owner’s process](docs/DEVELOPMENT-GOVERNANCE.md#31-阶段授权双循环与有界-pr-协作gov-001) and the applicable work item to locate the authorized task, intended user and evidence. [Issue #2](https://github.com/LordVenatagon/dsh-worknerve/issues/2) tracks the main product requirement. Maintenance, governance and design work use their own applicable issues or authoritative documents. The project-level [Apache License 2.0](LICENSE) applies to original and validly contributed materials the project has the right to license. Public access alone does not grant rights to third-party or unverified historical materials. Submit only material you have the right to share. No CLA or DCO policy is in force by this document.

从适用的阶段事项、当前授权与独立证据确认阶段状态。产品主需求见 #2。日常维护、治理和设计工作沿用各自适用的 Issue 或权威文档。请先阅读 [README](README.md)、[产品路线](docs/PRODUCT-ROADMAP.md)、[J06](docs/architecture/software/README.md#j06)、对应 DD、[AGENTS](AGENTS.md) 与 [GOV](docs/DEVELOPMENT-GOVERNANCE.md)。贡献不自动构成任务授权；历史团队治理 PR #27 已关闭，未采纳。获准范围内不重复请示。

## Workflow / 协作流程

1. Check existing [issues and pull requests](https://github.com/LordVenatagon/dsh-worknerve/issues). Raise substantial architecture, security, protocol or product changes for applicable review before normative implementation; authorized isolated experiments and proposed design diffs are welcome. Link the existing work item; avoid duplicate proposals and overlapping edits.
2. For product work, start with the [action a user needs to complete inside DSH](docs/PRODUCT-ROADMAP.md#dsh-first). Trace the change from its source through persistence and authorized reads to DSH. Follow dependencies, even when backend work comes first. Keep the fix and its integration checks together. Use a topic branch and PR for code or authoritative docs. Small doc fixes need no tracking Issue. For assigned engineering, start from the authorized main or integration SHA. Record scope, shared contract ownership, dependencies, independent acceptance criteria and non-goals. For substantial changes follow GOV-001/002/003; local reversible implementation is delegated within the accepted scope.
3. Follow the actual workspace and scripts, not historical simulation build commands. See [engineering and verification](docs/architecture/software/ENGINEERING.md). Do not claim an unrun check passed. Preserve existing independent fixtures, frozen artifacts and #10/PR #21; no access to sealed inputs, real enterprise systems or external artifacts without explicit authorization.
4. Use the [PR template](.github/pull_request_template.md). Link existing checks and note any gaps that affect use. Follow the [review scope on trusted main](docs/DEVELOPMENT-GOVERNANCE.md#pr-review). Explanatory edits and low-risk local fixes can use self-checks and CI. Features, changes to requirements, higher-risk or unclear changes require independent review. Preserve explicit task requirements. A non-implementer may accept an ordinary task within an explicit delegation. The maintainer decides stage exit and release separately. Main integration requires the applicable [DEV-MAIN-1 delegation](docs/DEVELOPMENT-GOVERNANCE.md#dev-main) or an explicit maintainer decision.
5. Keep effective designs in their existing authority per GOV-002 §8.7; decisions with independent history belong in docs/adr. Coordinate shared package manifests, catalog, lockfile and contracts before concurrent changes.

Engineering feedback / 工程反馈：follow [GOV-001 §4.1](docs/DEVELOPMENT-GOVERNANCE.md#41-工程反向反馈与分级设计变更gov-001). L0/L1 local contract-preserving changes may be designed, implemented and tested within the authorized task; L2 shared changes require affected-owner review and existing approval boundaries; L3 major decisions require structural review and owner approval. Any contributor may challenge accepted designs and propose corrections. Record evidence or uncertainty, impact, classification, disposition, responsibility and next check in the existing Issue/PR as applicable. Block only affected unsafe paths; keep unrelated authorized work moving. Update the authoritative design and affected acceptance/baseline references when changes are adopted. No additional meeting, blanket ADR, merge or deployment authority is introduced.

## Working with existing issues / 日常记录与决定请求

| 工作情境 | 记录位置与最少内容 |
| --- | --- |
| 首次提出目标或阶段 | 用 [需求模板](.github/ISSUE_TEMPLATE/requirement.md) 写使用方、实际入口、卡住的步骤和可验证结果。产品工作按完整业务依赖安排，DSH 是最终使用入口。目标和阶段已有权威入口时，补到原父事项。 |
| 父事项下需要独立分责或验收 | 按[原设计核对任务](docs/DEVELOPMENT-GOVERNANCE.md#按设计拆分与核对)。用 [任务模板](.github/ISSUE_TEMPLATE/task.md) 链接父事项、授权、原场景与验收，指明本项补哪段行为、谁验证组合、什么反例能判错。 |
| 轻量修正或日常进展 | 在原 Issue/PR 写改动或进展及检查结果。小型文档修正可直接用 PR。局部修复随原功能验证，不按内部步骤新设正式验收任务。按可信 main 的[审查范围](docs/DEVELOPMENT-GOVERNANCE.md#pr-review)区分说明修正与规则变更。 |
| 观察到缺陷或设计反例 | 在原事项记录基准、预期与观察、证据、影响、负责人和回归。确需独立跟进时用 [反馈模板](.github/ISSUE_TEMPLATE/feedback.md)。 |
| 交付、受托验收与阶段退出 | 用 [PR 模板](.github/pull_request_template.md) 链接实现及验证证据。在权威任务留交棒及适用的受托验收。阶段退出由维护者在父事项依据全范围覆盖和独立交棒作出决定。 |

只有需要用户参与的范围、权限、重大决策或阶段退出，在原事项按下列格式请求决定。已有依据直接链接；可逆的局部实施和已授权的普通工作按当前范围推进。

- **请决定**。写明需要谁决定什么，并标明适用时限。
- **依据与选择**。给出观察或证据、可行选项、推荐项及后果。
- **等待期间**。写明受影响和可继续的工作，以及决定后的负责人和下一步。
- **决定回填**。写明谁在何时作出什么决定，注明生效范围并链接权威记录。

## Safety and licensing / 安全与许可

Use synthetic data in public tests. Never commit credentials, private enterprise data, internal endpoints, hidden independent oracle or proprietary artifacts. Report vulnerabilities via [SECURITY](SECURITY.md), not public reproduction details. New dependencies must be free/open-source, auditable, license-compatible and justified; verify direct/transitive versions, source and integrity before admission. Do not assume a publicly available repository is licensed for reuse. Do not enable bots, external telemetry or paid services without approval.

## License / 项目级许可证

**Accepted and enacted — 2026-12-10.** The owner explicitly authorized creating the project-level Apache-2.0 LICENSE after the historical cleanup. This supersedes the prior requirement to postpone the root LICENSE until the full historical audit is complete; it does not assert completion of that audit. [LICENSE](LICENSE) contains the standard Apache License, Version 2.0, without project-specific edits.

Scope: original WorkNerve source, tests/synthetic fixtures, build/configuration scripts, original documentation/diagrams and contributions, to the extent the applicable rights holders have the rights to license them. Existing third-party code, content, notices and attribution remain governed by their own terms; third-party DSH/upstream code, trademarks, fonts and data are not automatically relicensed. Materials whose provenance or redistribution permission is unverified are not granted additional rights merely by inclusion in this repository. Independently maintained enterprise adapters and private business assets are not automatically covered; private data/credentials/hidden oracles must not enter this repository. Exclusion from Apache-2.0 is not permission to distribute otherwise unlicensed material; remediate any such finding separately.

项目级 Apache-2.0 已正式落地，未核实历史资产及第三方材料不自动取得新授权。依赖许可闭包、必要的第三方通知与归属仍在对应资产或正式发布前核实。此次仅新增根 LICENSE 和同步文档，不增设 CLA/DCO，不虚构版权主体，不批量添加 SPDX 头或 package license 字段，不授权发布。

### Historical asset rights audit / 历史资产权属核查（Open）

2026-12-10 static inventory at [556c604](https://github.com/LordVenatagon/dsh-worknerve/tree/556c604d2519635962d2fe9d58697ddd62c5b17c): complete Git tree (251 files; not truncated); no file named LICENSE/COPYING/NOTICE/COPYRIGHT in the expanded tree. The latest 100 main commit author accounts were LordVenatagon; original import [4791e4b](https://github.com/LordVenatagon/dsh-worknerve/commit/4791e4b9f9fb41379c9c772144ef841d9395079c) was attributed to github-actions[bot]. These are provenance clues, not proof of authorship, employment/IP ownership or permission. This is not an exhaustive contributor/history audit.

| Asset group | Static evidence | Remaining rights evidence / disposition |
| --- | --- | --- |
| packages (30), root/config/scripts/tests and verification (15) | Current source layout, limited prior marker scan; root manifest is private and target dependency lock not yet generated | Confirm original/contributed ownership, employer or third-party rights where applicable, exact dependency/license closure before redistribution; retain valid notices |
| docs (78) | Design documents, original project diagrams and external research references; citations are not redistribution grants | Confirm original text/diagram rights; inspect copied extracts, images and upstream code separately |
| baseline (13) and reference (84) | Frozen HTML and S1 HTML copy have identical blob ffc96857b864ffd35d3877d3e2e3f3659e182537; frozen HTML text scan found no literal HTTP(S) URL, external script/link/img src/href match, @font-face, image/font data URI or obvious license marker. P2.1 and S1/SIM02 READMEs describe synthetic fixtures and project-local derivation | Confirm actual origin of HTML, inline code/icons, image/screenshots and fixture sources; absence of matches is not proof. Review all other candidate/reference files separately |
| Historical archives (8; removed from current main tree) | Prior central-directory and original blob checks recorded in [repository navigation](docs/README.md#5-仓库资产与证据维护); original import preserved | Inspect nested entries and original sources/rights, including distinct historical versions; previous central-directory checks are not extraction, copyright or redistribution verification |
| Historical root evidence (3; removed from current main tree) and other recorded test evidence | Historical reports and simulated data claims | Verify no third-party/private data or protected screenshot content; preserve only lawfully distributable evidence |

**Current-tree cleanup (2026-12-10).** With owner approval, the eight ZIPs, three root regression logs and obsolete handoff checksum were removed from main and remain at [the pinned pre-cleanup commit](https://github.com/LordVenatagon/dsh-worknerve/tree/fcc13a8facabf9447ad536cff9c5aebf092cdf8b). Current-tree redistribution review no longer treats these as current release files, but publicly reachable history remains public: this deletion neither verifies the original distribution rights nor removes historical copies from Git. If unlawful distribution is found, separate remediation is still required. Retained reference, baseline and Pages assets remain subject to the rights audit. No LICENSE was added by that cleanup; the subsequent owner decision enacted the project-level LICENSE as described above.

**Exit / 退出条件.** Owner/actual rights holders confirm the rights to license identified original contributions (including historical assets, subject to their actual ownership and any employer obligations); identify any incorporated third-party material and its terms, attribution and redistribution status; resolve or remove/restrict material lacking lawful distribution rights; verify the exact LICENSE scope and notices. Public Pages also distributes the frozen Atlas HTML, so an exclusion from Apache-2.0 alone is not a remedy for lack of redistribution rights. Confirm the actual copyright attribution separately. The historical audit did not establish those facts, unpack/inspect all ZIP entries or approve a CLA/DCO. The subsequent project-level LICENSE decision is not an affirmative declaration of ownership of every asset. No third-party grant is inferred.


Reference practices: [VS Code contribution guide](https://github.com/microsoft/vscode/wiki/How-to-Contribute), [Apache Superset contribution entry](https://github.com/apache/superset/blob/master/CONTRIBUTING.md). Adopt only project-size-appropriate practices; no new team rules or review threshold are enacted here.
