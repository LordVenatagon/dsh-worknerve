# ADR 0002 · 原生会话如何辨认暂缺任务

**L1 局部兼容实现，2026-12-20。** 适用于 [#156](https://github.com/LordVenatagon/dsh-worknerve/issues/156) 的合成工作区与 NextGen SQLite 第 8 级迁移。沿用 [SEM-002/003](../BUSINESS-SEMANTICS.md)、[DD-01/02](../architecture/software/KERNELS.md) 和 [DD-07](../architecture/software/BINDING.md#native-trial)。不变更 rc.2、身份权威、授权或第一代验收。

## 决策与理由

任务编号可以同名，标题可改，来源修订会前进。把这些值直接当作身份，会把会话移给另一项工作。只检查最后一版，也会漏掉任务先移走又改回的历史。

- 两个[本机读单元](../../packages/worknerve/src/domains/adapter/task-sources.ts)独立保留修订和观察证据。宿主指定来源和允许范围。来源可报告任务及归属，不提供权限。沿用 DD-01 的来源实例、类型、资源范围、外部 ID 和可证实代次元组并存储原值。仅在专用合成工作区用其固定顺序 UTF-8 JSON 的 SHA-256 作短定位符，碰撞时拒绝提交。既有单来源与 GitHub 定位符保持原编码。
- 一个对象可以更正归属。分开保留对象身份、任务和阶段间的关系及当前可见性。缺席中断入队凭据和本轮新读取。若同一身份及关系再次可见，仍获授权的旧边与已核实活动可恢复。撤回的关系和退役代次不能被重新使用。没有新证据时不按名称自动合并或晋升其他主目标。
- 工作区、来源修订与证据、当前投影、会话边的可用状态在同一事务内推进。确认、实际开始与单次读取分别在写入时重验。清理要本人在指定会话确认，空操作也只推进一次关联修订，不返回失效对象及数量。

## 升级与残余

[迁移](../../packages/worknerve/src/infrastructure/session-targets.ts)从原确认回执中的版本开始，逐版核对端点及父级，保留快照、命令、边和轮次原记录。已换归属、缺少证据或无法证明迄今连续的旧关联不自动接续。旧格式没有轮次开始时的业务版本。若从当时选择到已确认读取（无读取时到升级）的区间包含缺席，无法证明开始时有效的旧活动只保留在库内。缺席前已核实的读取仍可查。失败整步回滚，不降级重写历史。

[会话回归](../../tests/integration/nextgen-native-session.test.mjs)与[双来源回归](../../tests/integration/nextgen-task-sources.test.mjs)覆盖升级、确认、重新归属、事务失败和撤权。安装版操作见[试用说明](../../packages/dsh-plugin/README.md#task-trial)。这些证据限于合成来源和本机接收器。
