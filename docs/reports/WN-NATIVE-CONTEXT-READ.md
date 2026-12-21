# WN Native Context Read

状态：实现候选，等待独立审查

## 目的

让已经绑定业务目标的原生 Agent Turn 在同一条受控 Turn 链路内读取当前任务的 Business Context 投影。该能力承接现有绑定、授权、版本和一次性凭单，不创建第二条 Agent 接口。

## 当前行为

- 只接受已绑定的 `task` 目标。需求、阶段和失效目标均 fail closed。
- 通过现有 `worknerve_current_business` 工具和既有 `nextgen_native_turn` 凭单完成读取。
- 仅在用户明确输入 `读取上下文`、`读取业务上下文`、`read context` 或 `read business context` 时切换为上下文读取。
- 读取复用 `taskContext` 投影，包含任务、父级阶段、相关人员、事件、证据、Agent 活动、交付物、关系和版本依据。
- 交付物只返回元数据和受控链接，正文仍需在工作台按当前授权单独读取。
- 凭单签发和兑现之间若发生撤权、目标变化、来源版本变化、审查失败或超出编码预算，读取失败并返回受控不可用结果。

## 设计边界

本候选没有新增公开 SDK、MCP、工具白名单、协议字段或企业写入能力。Adapter 仍负责来源读取，Business Context 仍负责投影和边界，Native Session 只负责把两者接到同一条 Turn 凭单上。反馈、语义纠偏、持续演进和跨任务读取不属于本候选。

## 验证

- `pnpm typecheck`
- Native Session 集成测试 20/20
- 受影响集成测试 103/103，覆盖 Adapter registry、GitHub 只读来源、Managed Adapter、Context 投影、来源隔离和 Native Session

## 后续

独立审查需要从撤权、版本变化、跨目标、非任务目标和过大投影等反例复跑。通过后再进入主线合并和下一项 Agent 业务融合能力。
