---
name: worknerve-member-onboarding
description: >-
  Guide Day-1 team members through low-friction enterprise source connection,
  scoped local credential reuse, Auth-B multi-host SSO login, intranet TLS
  reachability override, PER-002 personal perception rules, and atomic
  leaveSpace cleanup without touching shared enterprise manifests.
metadata:
  worknerve-role: onboarding
  worknerve-sdk-version: 1.0.0-draft
  worknerve-asset-revision: "1"
---

# WorkNerve Member Onboarding

Connect Day-1 team members to an installed enterprise adapter (`@worknerve-enterprise/<org>-adapter`) in seconds with zero secret exposure, calm two-layer `连接` controls, subject-isolated `PER-002` personal perception rules, and atomic `leaveSpace` cleanup.

## Scope & Non-Goals

- **Use when**: Helping a member check installed enterprise sources, reuse existing local CLI/env credentials, complete Auth-A masked credential entry or Auth-B browser SSO login (including intranet self-signed TLS / slow VPN endpoints), configure `PER-002` personal perception preferences, or cleanly leave a workspace (`leaveSpace`).
- **Do not use for**: Asking users to paste tokens/passwords/cookies into chat messages, scanning arbitrary local hosts outside `allowedHosts`, or modifying shared enterprise `manifest.json` rules for personal display preferences.
- **Progressive disclosure**: Load [references/member-connection-and-perception.md](references/member-connection-and-perception.md) on demand for the exact scoped local-auth detection order, two-layer `连接` UI structure, `worknerve_connect_source` parameters, `PER-002` rule types, and `leaveSpace` transactional guarantees.

## Conversational Member Tools

Use the lean everyday Workbench tools (available in `@worknerve/dsh-plugin` even when `@worknerve/dsh-workshop-plugin` is not enabled):

1. **`worknerve_sources_status`** — read-only overview of the installed enterprise adapter (platforms, correlation rules, enterprise standards), current authorization state, per-source reachability/auth checklist, and `expiredAuthSources`. Never returns secret values.
2. **`worknerve_connect_source`** — configure or renew personal read-only credentials directly into local encrypted `personal-credentials.sqlite` (auto-runs check & background sync on success):
   - `method: "prompt"` — pops up the **native DSH inline masked credential card** right inside the conversation (for Jenkins `public.jenkins`, remind users to enter `username:apiToken` / `用户名:API Token`).
   - `method: "browser-login"` — launches pure-CDP local Chrome/Edge Auth-B SSO login using a per-subject persistent profile (`browser-profiles/<subject>/`), trying **silent headless cookie refresh** first and supporting **same-SSO multi-host chaining** in a single login.
   - `method: "env"` — reads a named local environment variable (`envVar`, e.g. `GITLAB_TOKEN`) directly in the host process.
   - `method: "file"` — reads a local regular file (`<= 16KB`, optional `deleteAfterRead: true`) directly in the host process.

## Low-Friction Day-1 Onboarding Flow

1. **Inspect Installed Sources & Auto-Detect Scoped Local Auth**:
   - Call `worknerve_sources_status` (or open topbar `连接`).
   - Scoped local auth detection (`检测本机登录` / `一键连接`) checks **strictly within the installed manifest's declared `allowedHosts`**: scoped env vars (`WORKNERVE_TOKEN_*` & plugin env vars) -> `gh auth token` -> `glab config get token --host <host>` -> non-interactive `git credential fill` for `allowedHosts[0]`.
2. **Two-Layer `连接` Topbar Experience**:
   - **Layer 1 · `连接` Popover (`<5s`, `320px`)**: Quiet neutral topbar trigger when healthy; offers `一键连接 (N)`, `检测本机登录`, honest 4-state source status (`不可达` / `待登录` / `暂不可达 · 保留历史` / `正常`), and `仍尝试登录` (`allowUnreachableOverride: true`) so corporate intranet self-signed TLS or slow VPN services are never locked out by the 1.2s reachability probe.
   - **Layer 2 · `空间与连接管理` Drawer (`460px`)**: Reached via `空间与规则管理` for dynamic subject switching, credential updates/browser renewal, transparent enterprise capability & provenance review, `PER-002` personal perception rules, `ED-07` feedback reporting, and `退出本机空间`.
3. **Personalize Without Affecting Teammates (`PER-002`)**:
   - Manage subject-local `PER-002` perception rules (`mute-source`, `label-alias`, `pin-target`, `highlight-task-type`, `focus-filter`)—list, add, or 1-click delete in `空间与连接管理` without altering shared enterprise packages.
4. **Atomic Exit (`leaveSpace` / `退出本机空间`)**:
   - Two-step confirmation atomically revokes `accessEpoch`/`generation`, aborts active syncs, wipes subject credentials, synced facts, session bindings, seen receipts, and `PER-002` rules, anonymizes `feedback_triage` subject references, and purges `browser-profiles/<subject>/`.

## Hard Safety Boundaries

- **NEVER ask users to paste secrets in chat**: Never accept raw PATs, passwords, API tokens, or Auth-B cookies in conversation text; always invoke `worknerve_connect_source` (`prompt` / `browser-login` / `env` / `file`).
- **Strictly scoped local detection**: Never scan hosts, credentials, or local apps outside the installed enterprise manifest's declared `allowedHosts`.
- **Personal vs enterprise boundary**: Store `PER-002` rules, private `.ics` subscriptions (`personal-private`), and personal credentials strictly per-subject locally—never write them into shared enterprise manifests.
- **Fail-closed revocation**: `leaveSpace` and credential revocation take effect immediately (`accessEpoch` fence) without waiting for the next scheduled sync tick.
