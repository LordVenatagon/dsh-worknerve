# WN Native Context Read

适用于安装版 DSH 的本地离线试用，沿用 [#150 的纠偏边界](https://github.com/LordVenatagon/dsh-worknerve/issues/150)。

## 目的

让已经绑定业务目标的原生 Agent Turn 在同一条受控 Turn 链路内读取当前任务的 Business Context 投影。该能力承接现有绑定、授权、版本和一次性凭单，不创建第二条 Agent 接口。

## 当前行为

- 只接受已绑定的 `task` 目标。需求、阶段和失效目标均 fail closed。
- 通过现有 `worknerve_current_business` 工具和既有 `nextgen_native_turn` 凭单完成读取。
- 仅在用户明确输入 `读取上下文`、`读取业务上下文`、`read context` 或 `read business context` 时切换为上下文读取。
- 读取复用 `taskContext` 投影，包含任务、父级阶段、相关人员、事件、证据、Agent 活动、交付物、关系和版本依据。
- 交付物只返回元数据和受控链接，正文仍需在工作台按当前授权单独读取。
- 凭单签发和兑现之间若发生撤权、目标变化、来源版本变化、审查失败或超出编码预算，读取失败并返回受控不可用结果。
- 投影经过与工作台相同的授权查询。待核时保留人工比对，暂停向 Agent 交付含争议日期的完整上下文。排期缺口和隔离同样阻断交付。原始事实及已送达的会话记录保留。
- 接收后使用既有 SQLite 事务记录本轮已读版本和独立的 `task-context` 回执。普通摘要及各 PR 的比较进度保持独立。

## 设计边界

本候选没有新增公开 SDK、MCP、工具白名单、协议字段或企业写入能力。Adapter 仍负责来源读取，Business Context 仍负责投影和边界，Native Session 只负责把两者接到同一条 Turn 凭单上。反馈、语义纠偏、持续演进和跨任务读取不属于本候选。

## 验证

- `pnpm typecheck`
- `node --conditions=worknerve-source --test tests/integration/nextgen-native-session.test.mjs tests/integration/nextgen-schedule-source.test.mjs tests/integration/managed-adapter.test.mjs`
- 设置[试用安装目录](../../packages/dsh-plugin/README.md#schedule-review)并构建后，运行 `node tests/host/dsh-native-session.mjs` 核对两种已读版本、已观测到的完成事件、重启及撤权。再加 `--schedule-review`，在待核和隔离时拒绝上下文，纠正后恢复。先读取第 4 版任务上下文，普通问答仍能核对 18 日到 22 日的唯一正式改期。
