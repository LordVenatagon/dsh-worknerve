# WN Native Host Observation

状态：实现候选，等待独立审查

## 目的

把已授权、已绑定 Native Turn 的宿主生命周期结果保留为只读观察。它服务于关联和 Context 消费，不改变业务任务状态，也不接入通用反馈或演进状态机。

## 当前行为

- 已看到可信 `turn/end` 时记录 `observation: observed`。
- 宿主提供的 `completed`、`error`、`cancelled` 和 `aborted` 分别映射到现有终态。其他 reason 保持 `state: unknown` 和 `endReason: unknown`。
- 进程中断、没有结束事件或旧 owner 的 running 记录保持 `state: unknown`、`observation: unknown`，不补造终态。
- 观察记录继续受现有 session、generation、namespace、workspace、目标边和撤权栅栏保护。
- UI 只增加观测完整性提示。它不把 Agent 结果改写成任务完成、失败或删除。

## 设计边界

字段只属于内部 NextGen Native DTO，不扩展 rc.2 的 `agent.activity`，不新增 MCP、FeedbackCase、企业写入、自动调度或跨宿主协议。未从获准 DSH 宿主真实事件观察到的 reason 不加入白名单。

## 验证

- `pnpm typecheck`
- Native Session 集成测试 22/22
- migration 重启、旧布局恢复和未知 reason 反例
- 真实安装版 `tests/host/dsh-native-session.mjs` 的基础 Native binding/restart/revoke 路径，使用 `$env:WORKNERVE_DSH_DESKTOP_ROOT='D:\tools\dsh'`。该宿主脚本未直接断言新增 observation/endReason 字段，因此新增语义以合成集成反例为准。
- 真实安装版 `tests/host/dsh-github.mjs --confirm-read` 的当前仓库 GitHub/Project #1 只读路径，使用同一根路径。该路径验证现有真实数据链路，不扩大企业接入授权。

宿主命令依赖上述本机安装路径。未设置该环境变量的隔离审查环境将保持未运行，不作为宿主 PASS 证据。

## 后续

独立审查需确认缺结束事件、未知 reason、重放、重启、撤权和旧绑定不会产生伪终态。只有真实 DSH 事件提供稳定结构化 reason 时，才考虑增加更细状态。
