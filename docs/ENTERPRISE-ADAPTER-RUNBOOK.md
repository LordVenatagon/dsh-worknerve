# WorkNerve 企业级 Adapter 与安装版 DSH 工作坊操作手册

本手册面向企业级 Adapter 维护者与首次接入成员，覆盖外网离线备包、内网重绑定、自研无文档平台授权浏览器探索、真实安装版 DSH（`<本机获准 DSH 安装目录>`）启动与实测、重启恢复、撤权验证以及 4 类演化更新与安全回滚边界。架构边界详见 [ADR-0005](adr/0005-enterprise-adapter-foundation-and-workshop.md)。

> [!IMPORTANT]
> 所有命令均在 **Windows PowerShell 5.1** 下执行；使用 `pnpm.cmd`，浏览器探索默认无头（`headless: true`），`start-dsh` 仅使用隔离 `--state` 目录与独立 `DSH_HOME`，绝不读写日常 DSH 配置目录。个人 Token、SSO Cookie、私有日历 URL 仅保存在本机隔离数据库或本机私有文件中，绝不进入共享制品、日志或外部模型。

---

## 1. 前置条件

在仓库根目录执行依赖安装与正式产物构建（生成独立无头工作坊插件 `packages/dsh-plugin/dist/dsh-workshop`、历史兼容入口 `packages/dsh-plugin/dist/enterprise-workshop` 及内置 6 项工作坊与成员接入 Skill）：

```powershell
pnpm.cmd install --frozen-lockfile
pnpm.cmd build
```

配置已授权安装的 DSH Desktop 根目录（示例为 `<本机获准 DSH 安装目录>`，目录下需存在 `DeepSeek Harness.exe`）：

```powershell
$env:WORKNERVE_DSH_DESKTOP_ROOT = '<本机获准 DSH 安装目录>'
```

查看统一命令行帮助：

```powershell
node scripts/worknerve-enterprise.mjs --help
```

---

## 2. 外网备离线基板 → 带入内网重绑定

当企业内网无公网或无外部模型访问权限时，按「外网备候选基板 → 带入内网重绑定与实测验证 → 外部人工锁摘要分发」两段式流程推进。

### 2.1 外网打包离线基板草案（`pack-substrate`）

在外网根据目标平台版本（如 `gitlab-15.11`、`jenkins-2.387`、`jenkins-2.440`）准备好候选 `manifest.json` 后，执行零秘密校验、计算规范 SHA-256 摘要并生成自包含离线目录：

```powershell
node scripts/worknerve-enterprise.mjs pack-substrate `
  --manifest .\draft\enterprise-manifest.json `
  --out .\dist-offline\enterprise-draft
```

输出目录内容：
- `manifest.json`：通过 `validateAssetPackageManifest` 与零秘密门禁校验的候选资产清单（不含自批准字段）。
- `digest.sha256`：规范 JSON 的 SHA-256 摘要，供外部人工审查与批准锁定。
- `README.txt`：包含包标识、版本、目标平台版本声明、精确摘要及内网重绑定说明。

### 2.2 带入内网重绑定真实实例（`rebind-intranet`）

将外网离线目录带入内网后，准备仅含内网主机名、作用域与版本声明（**严禁包含任何凭据或 Cookie**）的 `overrides.json`：

```powershell
node scripts/worknerve-enterprise.mjs rebind-intranet `
  --draft .\dist-offline\enterprise-draft\manifest.json `
  --overrides .\intranet\rebind-overrides.json `
  --out .\dist-offline\enterprise-intranet
```

- 重绑定会生成新的 `manifest.json` 与**全新的 `digest.sha256`**（旧外网草案摘要自动失效）。
- 重绑定后的候选处于 `candidate-unapproved` 状态，必须先在内网完成真实 `check()` 探测、留出验证与外部人工审批锁摘要后，才允许安装。

---

## 3. 自研无文档平台授权浏览器探索（`probe-browser`）

针对仅支持企业浏览器 SSO 会话（Auth-B）、无公开 API 文档的自研需求/独立待办平台，采用 L0/L1/L2 分层受控探索：
- **L0 被动观察**：记录正常浏览时的 DOM 结构线索与只读接口响应结构，自动剥离 `Cookie`、`Set-Cookie`、`Authorization`、`PRIVATE-TOKEN` 及敏感字段。
- **L1 白名单只读探测**：支持自研平台常见的 HTTP `POST` 查询接口（如 `/api/req/query`、`/api/todo/list`）分页探测。
- **L2 写操作默认拦截**：任何修改/审批类接口（如 `/api/req/approve`）在浏览器层与引擎层均默认拦截，绝不编入 `readOnly: true` 同步清单。

### 3.1 默认无头模式（自动化/测试环境默认）

```powershell
node scripts/worknerve-enterprise.mjs probe-browser `
  --url http://127.0.0.1:41001/portal `
  --login-url http://127.0.0.1:41001/login `
  --read-probe POST:/api/req/query `
  --out .\local-scratch\portal-bundle.json `
  --cookie-out .\local-scratch\local-portal-cookie.json
```

### 3.2 显式 `--headed` 人工交互登 SSO（仅人工需要完成企业 SSO / MFA 时使用）

```powershell
node scripts/worknerve-enterprise.mjs probe-browser `
  --headed `
  --login-url https://portal.intranet.example/login `
  --url https://portal.intranet.example/portal `
  --out .\local-scratch\portal-bundle.json `
  --cookie-out .\local-scratch\local-portal-cookie.json
```

在弹出的受控浏览器中完成本人 SSO/MFA 登录并进入目标页面后，回到终端按回车继续 L0/L1 采集：
- `--out` 仅写入经 `importSanitizedBundle` 二次校验通过的**零秘密 `SanitizedObservationBundle`**（可安全带出做离线建模，不含任何 Cookie 或 Token）。
- `--cookie-out` 为**本机私有文件**，仅保存 Auth-B 会话 Cookie 供本机 Credential Broker 绑定；脚本绝不将 Cookie 打印到终端或写入 `--out`。

---

## 4. 在安装版 DSH 中启动与实测（`start-dsh`）

### 4.1 启动隔离安装版 DSH Web Host

```powershell
$env:WORKNERVE_DSH_DESKTOP_ROOT = '<本机获准 DSH 安装目录>'
node scripts/worknerve-enterprise.mjs start-dsh `
  --state D:\worknerve-local\enterprise-state `
  --endpoints .\intranet\endpoints.json `
  --subject zhou
```

常用参数说明：
- `--state <dir>`：隔离状态目录，存放独立 `DSH_HOME` / profile、`enterprise-adapter.sqlite`（SQLite/WAL 业务与资产库）与 `personal-credentials.sqlite`（独立本机个人凭据库）。退出后自动保留，便于重启恢复。
- `--endpoints <endpoints.json>`：受信任实例路由配置文件（映射 `sourceInstanceId::operationKey` 到内网 `baseUrl` / `method` / `path` / `tokenHeader`，不含任何密钥）。
- `--subject <id>`：默认本机成员主体标识（如 `zhou`）。
- `--machine-json`：终端命令逐行输出单行 `Enterprise {...}` JSON，供自动化验收复跑。
- `--live-llm`：默认加载离线固定响应通道（`worknerve-enterprise-tape`）用于确定性验收；仅在需要接入已配置的真实 DSH LLM 时显式传入 `--live-llm`。
- `--keep-state`：未传 `--state` 使用系统临时目录时，退出后仍保留该临时目录。

启动就绪后，终端会打印本机鉴权访问地址：

```text
WorkNerve 企业工作坊 URL: http://127.0.0.1:<port>/?token=...
```

> [!WARNING]
> 该地址含本机临时会话凭据，请仅在本机浏览器打开，勿分享或写入日志。未认证访问 `/__worknerve_enterprise/*` 均按 fail closed 返回 `401/403`。

### 4.2 终端运维与成员授权绑定命令

在 `start-dsh` 启动后的同一终端内逐行输入以下命令（所有授权、安装、凭据写入均走受信任终端 IPC，聊天文本或模型参数绝不能越权执行）：

```text
# 1. 查看当前宿主与内置 6 项工作坊与成员接入 Skill 状态
status

# 2. 按外部人工锁定摘要安装重绑定后的企业基板（拒绝自批准或篡改摘要；摘要直接取自 digest.sha256，格式为 sha256:...）
install .\dist-offline\enterprise-intranet\manifest.json <sha256:...摘要> sec-reviewer

# 3. 授予本机成员访问权限并查看按清单驱动的首次接入引导（不扫描无关本机软件）
grant zhou
onboarding

# 4. 配置本机个人凭据（Auth-A Token / Auth-B 浏览器 SSO Cookie，仅写入 personal-credentials.sqlite）
set-token zhou acme-gitlab <personal-pat>
set-token zhou acme-jenkins-sit <user:api-token>
set-token zhou acme-jenkins-prod <user:api-token>
set-token zhou acme-cal-enterprise <corp-cal-token>
set-cookie zhou acme-portal "SID=..." 2026-12-31T00:00:00Z

# 5. 实测目标平台版本探测与权限校验（输出各实例真实版本与 versionDrift）
check zhou

# 6. 执行受限 ReadPort 只读同步并持久化到 SQLite/WAL
sync zhou

# 7. 查看持久化多跳关系图与生效企业规范
graph zhou
standards zhou
```

### 4.3 安装版 DSH 原生会话指令实测

在浏览器打开 `WorkNerve 企业工作坊 URL`，点击「继续」进入默认工作区原生会话，可直接发送以下只读指令（工具 `worknerve_enterprise_workshop`）：
- `状态` / `进度`：查看已安装企业基板版本/摘要、内置 Skill 数量、实例绑定与持久化游标。
- `技能`：列出打包内置的 6 项工作坊与成员接入 Skill（`worknerve-adapter-init`、`worknerve-platform-inspector`、`worknerve-adapter-builder`、`worknerve-standards-curator`、`worknerve-adapter-evolution`、`worknerve-member-onboarding`；随无头插件 `dist/dsh-workshop` 及兼容包 `dist/enterprise-workshop` 分发）。
- `规范`：按当前授权读取 `TrustedAssetRegistry` 投影的全企业 Git 提交/分支规范与企业封网日历优先级。
- `引导`：查看按当前企业基板清单生成的成员接入待办项。
- `检查连接`：触发真实 `check()` 探测各实例服务端版本、字段能力与漂移提示。
- `同步`：执行多实例只读同步并将实体、多跳线索与游标写入 SQLite/WAL。
- `待办`：查看独立待办任务（无需求归属）、已关联任务、多跳缝合链路（`Jenkins -> GitLab MR/分支 -> 待办 -> 需求`）及重名 `candidate` 提示（Jenkins 构建成功绝不改写需求完成态）。

### 4.4 重启恢复与即时撤权验证

1. **重启恢复**：在终端输入 `q` 回车正常关闭 Host，再使用**同一个 `--state` 目录**重新运行 `start-dsh`。无需重装基板或重跑同步：
   - 启动时会自动重新校验磁盘中已安装 `manifest_json` 的 SHA-256 摘要（若磁盘被篡改则 fail closed 拒绝启动）。
   - 已安装基板、个人凭据（隔离库）、同步实体、多跳关系链与断点游标全部从 SQLite/WAL 自动恢复。
   - 在原生会话发送 `规范` / `待办` 仍可直接返回已持久化结果。
2. **撤权即停（Fail Closed）**：在终端执行：
   ```text
   revoke zhou
   ```
   撤权后，该主体对应的同步投影与凭据句柄立即失效：已认证访问 `/__worknerve_enterprise/graph`、`/__worknerve_enterprise/assets` 以及原生会话中的 `规范` / `待办` 均立即拒绝（`403` / `revoked`），且不影响其他成员主体的数据隔离。

---

## 5. 4 类演化更新与安全回滚边界

企业级 Adapter 持续演化遵循 `planWorkshopUpdate` 与 `validateSafeRollback` 门禁，所有更新均须生成新 SHA-256 摘要并经外部审查后生效：

| 演化类型 | 触发场景 | 分流判定 | 运行时行为与安全边界 |
| --- | --- | --- | --- |
| **1. 平台升版 / 字段漂移** | 自研平台状态码变更、Jenkins/GitLab 升版导致映射或关联规则调整 | `mapping-correction`（`requiresKnowledgeGuard: true`） | 仅精准隔离受影响的 `affectedGroups` 并触发 `KnowledgeGuard` 回放纠偏，不伪造历史业务事件 |
| **2. 实例拓扑增量增删** | 新增第 3 套 Jenkins（如 `jenkins-uat`）或移除退役实例 | `topology-change`（`preserveExistingCursorsAndCredentials: true`） | 仅针对 `addedInstances` / `removedInstances` 变更；**绝不重置**未变更实例的游标与成员本机凭据 |
| **3. 全企业规范 / 日历更新** | 调整 Git 提交规范、发版窗口、企业封网/调休优先级或消费提示 | `standard-refresh`（`requiresKnowledgeGuard: false`，`refreshRegistryOnly: true`） | 审查重签后直接刷新 Trusted Asset Registry 投影，**不隔离**历史业务事实 |
| **4. 双网离线升级与安全回滚** | 外网产出新离线包 → 内网 `rebind-intranet` 验证重签；或成员升级异常回退 | `validateSafeRollback` | 仅允许回滚到经批准且未撤回的历史版本；**拒绝** `knownBadDigests`、已撤销或已知错误解释的摘要，且回滚**绝不恢复**已撤权数据 |
