---
name: Defect or semantic feedback / 缺陷或语义反馈
about: Record an observed gap with evidence
title: "[DEFECT] "
labels: bug
---

<!-- 能在原需求、任务或 PR 内处理时直接追加记录。敏感安全问题通过 SECURITY.md 报告。 -->

## 观察与反证 / Observation and counterexample

- 稳定 ID、关联事项或设计 ID、观察时间、环境、入口及基准 SHA 或版本。未知项用 Unknown。
- 写明想完成的事、实际困难、影响及已有证据。即使符合旧设计，也可反馈设计本身的局限。若有反例，指出触发条件和被推翻的假设或结论。

## 处置与回归 / Disposition and regression

- 按 GOV-001 §4.1 记录 L0–L3、修正候选或待验证问题、处置结果、负责人和下次检查。列出受影响路径及可继续的独立工作。
- 记录回归断言、验证人及实际证据。通过后链接已更新的权威设计、验收基准或任务。确需用户决定时在原事项使用 CONTRIBUTING 的决定请求格式。
