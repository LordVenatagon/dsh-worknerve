# DSH WorkNerve — 迁移规范与工程边界

## 优先级冲突
架构基准取代旧 P2 对整个产品的范围限制（Agent Bridge、智能 Adapter 已进入第一代）；不取代冻结 UI 或 P2 前端验收。S1 OPEN-GATES 中要求早期真实样本的建议由用户最新决策调整为先模拟；正式发布仍须真实授权接入，模拟通过不等于正式验收。SIM02 不替代 S1 Schema；两份 Schema SHA256 均为 711dc82b546c6670696f68164b25fd9487cb3cef07bf2bcdac9769a428c93ea2。P2.1 legacy ID、整数 revision、旧 bridge 不固化为新标准。R01 只是一份候选修复。

## 架构补充与实施范围

2026-12-06 用户确认第二轮审计的逻辑架构补充：产品七层、Adapter 控制平面、关系解析、智能生成独立验证、Context 消费契约、运行与接入生命周期、集中发布矩阵。以现有 Architecture Baseline 1.0、冻结 Atlas 与 rc.2 为基础，不另起协议、不扩大 CODEX-TASK-01。详细见 [产品愿景](PRODUCT-VISION.md)、[Adapter](ADAPTER-ARCHITECTURE.md)、[Context](BUSINESS-CONTEXT.md)、[生命周期](INTEGRATION-LIFECYCLE.md)、[发布门槛](FIRST-RELEASE-GATES.md)。后续实际实现按任务和 ADR；候选执行实体及包格式等不得当作已经锁定的接口。

## 正式软件架构重新设计（2026-12-08，用户确认设计方法）

统一软件详细设计阶段不以 SIM03/04 等现有模拟切片的目录、局部实现或代码形态为约束。用户要求在确定正式结构前充分吸收成熟开源项目的实际源码设计实践，以已确认 T01–T06 逻辑、Architecture Baseline 1.0 及其后续权威修订、Atlas 4.5.6、rc.2 兼容约束与 FR/P2/EP 为设计输入，重新评估模块、包、进程、数据所有权和依赖结构。已有切片及测试仍作为独立验证、回归和可复用能力证据，不要求沿其代码布局逐步抽取，也不预先决定丢弃所有实现。下列原建议目录及局部技术路径均不是此次最终软件设计；实际架构候选在完成源码对照后另行确认。此方向不授权改变既有协议、验收、在途独立任务或真实平台访问；用户后续已授权 main 的结构整理与旧验证归档，原 ADR-0001 仅约束固定历史切片。

正式软件架构、详细设计与工程准备统一由 [J06 入口](architecture/software/README.md#j06) 导航至各职责设计卷；[历史源码研究](research/SOFTWARE-RESEARCH.md) 独立保留，不等于已确认架构。

## 现行工程结构与历史验证隔离（2026-12-09）

用户明确正式工程不以早期验证代码为中心，main 已落实 [packages](../packages/) 与 [tests](../tests/)，详细维护责任、接口和 M1 退出由 [STRUCTURE](architecture/software/STRUCTURE.md) / [J04](architecture/software/ENGINEERING.md) 管理，不另建平行架构。六域、四内核、contracts/presentation/dsh-plugin 的结构已落位，未实现能力 unavailable。SDK/执行器/平台工程待原独立验收及授权，不预建竞争 ABI。正式根只面向新工程，旧 SIM03/04 源码及 oracle 归 [verification](../verification/legacy/sim03-04/README.md)，精确旧环境及初期建议目录见 [历史固定版本](https://github.com/LordVenatagon/dsh-worknerve/blob/e8a00f1a1974cf487de151bd20bf9b2c45d79023/docs/TRANSITION.md)。原 schema、独立预期及已验收事实保留，不要求继续以旧目录、运行依赖或测试默认入口约束新架构；实际复用/迁移能力仍需适用差分证据，不能降低 FR/P2/EP。#10 独立分支不改。本段为 2026-12-09 时点状态：根新 lock 及完整 M1 当时尚待实证，不启动业务实现或真实企业接入。2026-12-14 维护者已确认 M1 阶段验收通过并恢复 M2 #49 的原合成范围，当前状态以 [#2 决定](https://github.com/LordVenatagon/dsh-worknerve/issues/2#issuecomment-7692749711) 和 [#49](https://github.com/LordVenatagon/dsh-worknerve/issues/49#issuecomment-7692762785) 为准；真实企业接入仍不因此获准。

## Agent 工程能力与迁移

遵循 [Agent Engineering Guide](AGENT-ENGINEERING.md)：先审计已有工程与宿主实际能力，再做最小必要增量；原生浏览器、工作树、子 Agent、审查等能力按可用性选用，不默认安装重复工具。项目自动化测试与 Agent 临时操作是不同职责，原 P2、G、FR 验收不变。长期 Harness 优化应作为独立授权任务，不能阻塞或扩大当前已获准任务（CODEX-TASK-01 为已验收历史规格）；项目研发 Skills 与面向产品的 Builder/Evolution Skills 不混用。真实 GitHub 研发数据可作为后续授权的感知验证场景，不替代独立模拟 oracle 或真实企业发布验收。

## 回归命令（从各参考目录运行）
- reference/P2.1: `node --test tests/domain.test.mjs`
- reference/S1-RC02-05: `python -B -m unittest discover -s tests -v`
- reference/S2-SIM02: `python -B -m unittest discover -s tests -v`
- SIM02 trace: `python run_trace.py`（在临时副本内运行，避免覆盖历史证据）。
- 浏览器脚本历史上依赖 Python Playwright 与 Linux Chromium 路径；迁移时显式配置路径，验证实际现代宿主，不能以 set_content 代替 origin/存储/真实手势测试。

## 未完成
S1 OPEN-GATES G1–G9 继续追踪；SIM02 SQLite 整体检查点不是生产安全存储。真实 ACL、在途撤权即时阻断、缓存分区、分页一致性、日志截断/游标过期、持久化增量、跨设备身份、真实宿主和企业分发均未验收。不要以模拟批准列表声称正式审批。SIM02 只有一家企业的五种来源，后续补独立异构企业。正式协议1.0仍未冻结。
