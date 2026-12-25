# Day-1 Member Connection, Scoped Local Auth, Two-Layer `连接` UI, `PER-002` Rules & `leaveSpace`

Detailed operating reference for `worknerve-member-onboarding` (ADR-0005 §2.5, §6.2–§6.8, T03 `PER-002`, T05 Lifecycle).

## 1. Zero-Copy Scoped Local Auth Auto-Detection

When a member joins an enterprise workspace with `@worknerve-enterprise/<org>-adapter` installed, WorkNerve checks existing developer credentials **strictly scoped to the installed topology's `allowedHosts`** (zero arbitrary host scanning, zero secret echo to logs/HTTP/LLM):

1. **Scoped Environment Variables**:
   - Instance-specific `WORKNERVE_TOKEN_<UPPER_ALNUM_SOURCE_ID>`
   - Standard plugin variables: `GITHUB_TOKEN` / `GH_TOKEN` (`public.github`), `GITLAB_TOKEN` / `GL_TOKEN` (`public.gitlab`), `JENKINS_TOKEN` (`public.jenkins`), `CONFLUENCE_TOKEN` (`public.confluence`), `MATTERMOST_TOKEN` (`public.mattermost`).
2. **GitHub CLI (`gh`)**:
   - `gh auth token` when `pluginId === 'public.github'` or `allowedHosts` includes `github.com` (read-only check; WorkNerve never installs or modifies CLI binaries).
3. **GitLab CLI (`glab`)**:
   - `glab config get token --host <allowedHosts[0]>` for `public.gitlab`.
4. **Git Credential Helper (`git credential fill`)**:
   - Non-interactive query strictly for `protocol=https` and `host=<allowedHosts[0]>`; automatically formats `username:password` when Basic auth is required (such as `public.jenkins`).

Matched tokens are written directly into `personal-credentials.sqlite` for the active dynamic subject and trigger quiet background sync automatically.

## 2. Two-Layer `连接` Topbar UI & Intranet TLS / VPN Override

### Layer 1 · Glanceable `连接` Popover (`<5s`, `320px`)
- **Calm Figure-Ground Trigger**: Shows neutral `连接` when uninstalled or when all sources are healthy; shows a subtle warning/danger indicator only on actionable exceptions (`连接 · N 待登录`, `连接 · 不可达`).
- **Batch Bar**: `一键连接 (N)` (`POST /__worknerve_enterprise/connect-batch`) + `检测本机登录` (`POST /__worknerve_enterprise/detect-local-auth`) when at least one source needs authentication.
- **4-Priority Honest Per-Source Status**:
  1. `unreachable`: `<host> 服务未启动或不可达` (`1200ms` HTTP pre-check; any HTTP status including `401`/`403` counts as `reachable: true`).
  2. `needs-login`: inline `登录` / `重新登录` action (masked input or 1-click browser SSO login; displays `用户名:API Token` placeholder hint for `public.jenkins`).
  3. `stale`: `暂不可达 · 保留历史` (exponential backoff active up to 15m; manual sync or credential update clears backoff immediately).
  4. `healthy`: quiet neutral `正常`.
- **Intranet Self-Signed TLS / Slow VPN Override**:
  - Corporate intranets with custom/self-signed TLS certificates or high-latency VPN tunnels may fail the fast `1200ms` reachability probe (`reachable === false`).
  - Users are **never locked out**: Layer 1 provides a secondary `仍尝试登录` (`allowUnreachableOverride: true`) action—and in chat, calling `worknerve_connect_source` directly for that `sourceInstanceId` proceeds with browser SSO or masked token setup regardless of pre-check status.
- **Cold-Start Workshop Gate**:
  - If no enterprise adapter is installed yet, `开始构建企业连接` launches a Workshop build session in `WorkNerve 业务观察` when `@worknerve/dsh-workshop-plugin` is active (`workshopPluginActive !== false`); otherwise it displays a clear guide to enable `@worknerve/dsh-workshop-plugin` in DSH Plugins.

### Layer 2 · `空间与连接管理` Right-Side Drawer (`460px`)
- **Section 1 · `连接与账号`**: Dynamic subject switcher (resolved from connected account / OS user—never hardcoded to any demo ID), batch connect, per-source `更新凭据` / `一键浏览器续期`, background auto-sync & silent renewal status, and two-step `退出本机空间`.
- **Section 2 · `当前企业能力`**: Human-readable connected platforms, correlation rules, enterprise standards, custom layers, `hostArtifacts` summary (`本机执行痕迹 · 非企业正式完成`), and collapsible `<details>技术与校验信息</details>` (package ID/version, SHA-256 digest, Holdout `ValidationReport`, L2 module count).
- **Section 3 · `演进、审批与反馈`**: Structured `PER-002` rule manager, `ED-07` issue reporter with real `availableGroupKeys` dropdown and open feedback list, `KnowledgeGuard` quarantine status (`隔离中` vs `待重同步验证` J02-A) with `验证并解除隔离`, and safe rollback (`canRollback`).

## 3. Conversational `worknerve_connect_source` & Auth-B Multi-Host SSO Chaining

| `method` | When to Use | Key Arguments & Security Behavior |
| --- | --- | --- |
| `"prompt"` | Auth-A PAT / API token (or manual cookie header) when no local CLI/env credential exists | `{ sourceInstanceId, method: "prompt", reason? }`. Emits `credential-request` to render the **native DSH inline masked credential card** in chat (`120s` timeout). Secret writes straight to `personal-credentials.sqlite`, never entering LLM messages. |
| `"browser-login"` | Auth-B corporate SSO portals (`enterprise.<tenant>.portal`, SSO Confluence/Mattermost) | `{ sourceInstanceId, method: "browser-login", loginUrl? }`. Uses per-subject persistent Chromium profile (`browser-profiles/<subject>/`): attempts fast (~8s) **silent headless refresh** first, falling back to headed login only if session expired. In batch connect, `additionalUrls` chains all same-SSO hosts in **one browser session**, mapping `capturedCookiesByHost` per source. |
| `"env"` | Token already exported in user's shell environment | `{ sourceInstanceId, method: "env", envVar: "GITLAB_TOKEN" }`. Host reads `process.env[envVar]` directly without echoing value. |
| `"file"` | Token stored in a protected local file (`<= 16KB`, non-symlink) | `{ sourceInstanceId, method: "file", filePath, deleteAfterRead?: true }`. Host reads file directly and optionally unlinks temporary secret file immediately after SQLite commit. |

## 4. `PER-002` Personal Perception Rules (List / Add / Delete)

Members tailor their own Workbench & Agent signal-to-noise ratio locally without creating governance tickets or modifying shared enterprise manifests:

| `PersonalPerceptionRuleKind` | Effect on Active Subject Only | Example `target` / `value` |
| --- | --- | --- |
| `mute-source` | Suppresses noisy non-blocking items from a specific `sourceInstanceId` in personal focus views | `target: "mm-general"` |
| `label-alias` | Displays a familiar personal alias alongside official source/group labels | `target: "jenkins-pay-sit"`, `value: "支付 SIT 构建"` |
| `pin-target` | Pins a priority requirement or standalone task to the front of personal workspace views | `target: "PAY-2026-03"` |
| `highlight-task-type` | Highlights specific `taskType` badges/signals (e.g. `INCIDENT`, `HOTFIX`) | `target: "HOTFIX"` |
| `focus-filter` | Prioritizes a target domain/prefix or owner scope in personal focus summaries | `target: "PAY-"` |

- **List & Create**: View active rules in `空间与连接管理 -> 演进、审批与反馈`, or submit via `个人偏好 (PER-002)` feedback triage (`category: "personal-preference"`).
- **Delete**: Click `删除` (`POST /__worknerve_enterprise/perception-rules/delete` with `{ ruleId }`) to remove any rule immediately with zero impact on teammates.
- **Personal Custom Layers**: When Workshop tools are enabled, `worknerve_workshop_define_layer` (`mode: "personal-save"` / `"personal-delete"`) also persists declarative timeline/feed layers per subject in SQLite.

## 5. `leaveSpace` Atomic Cleanup Guarantees

Triggering `退出本机空间` (`leaveSpace(subject)` / `revokeSubject(subject)`) executes an immediate fail-closed cleanup for that subject:

1. Advances/revokes `accessEpoch` and `generation` fences and aborts any in-flight sync `AbortController` immediately.
2. Atomically purges the subject's rows in `personal-credentials.sqlite` and subject-scoped tables in `enterprise-adapter.sqlite` (`synced_entities`, `correlation_hints`, `source_checkpoints`, `source_health`, `schedule_history`, `session_bindings`, `host_artifacts`, `seen_receipts`, `perception_rules`, `personal_custom_layers`).
3. Anonymizes `feedback_triage.subject` to `'[revoked]'` so shared `ED-07` engineering diagnostics retain zero subject PII.
4. Deletes the subject's persistent Auth-B browser profile directory (`browser-profiles/<subject>/`) with bounded Windows file-lock retries plus a durable `.pending-purge-*.json` tombstone swept on startup so SSO cookies never leak across account switches.
