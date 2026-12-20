// The public exercise uses separately curated engineering observations and
// deployment definitions. Neither one carries an approval or oracle.
import { canonicalJsonText } from '../domains/adapter/nextgen.ts';
import { exactRecord } from '../domains/adapter/release-log.ts';
import { reviewRelease } from './release-engineering.ts';
import { readTrialJson } from './release-package.ts';

type Source = Readonly<{
  tenant: string; project: string; capture: string; definition?: string;
}>;
const modeLabel = { compose: '新组合', revision: '修订', reuse: '复用' };
const blocked = (question: string) => ({ phase: 'blocked', question } as const);

export async function inspectSchedule(source: Source) {
  const { tenant, project, capture, definition } = source;
  const review = await reviewRelease({ mode: 'build', tenant, project }, capture);
  if (review.status === 'blocked') return blocked(review.question);
  if (review.status !== 'candidate' || review.checks.length !== 1) return blocked('请核对唯一的完整原生修订。');
  const { rule, profile, evidence: [e] } = review.artifact;
  const detail = [
    tenant + ' / ' + project + ' / R-101 · ' + profile.platform + ' · ' + profile.operation,
    '第 ' + e.sequence + ' 版 ' + e.snapshot + '，' + rule.process + ' / ' + rule.state +
      '，编辑 ' + e.editId + ' 与审计 ' + e.auditId + '（' + rule.action + '）指向 ' + rule.field + '。',
    '卡片当前值与编辑后值一致，' + e.prior + ' → ' + e.date + '。这只能证明字段变更，不能证明需求完成。'
  ];
  if (!definition) return { phase: 'observed', detail, pin: review.pin } as const;

  // A field name, a workflow match and even an internally consistent edit
  // are insufficient. Require the precise applicable enterprise definition.
  let note;
  try { note = readTrialJson(definition, 2048); }
  catch { return blocked('企业定义格式无效，请取得对应部署的原始定义。'); }
  if (!exactRecord(note, ['reference', 'platform', 'tenant', 'project', 'ticket', 'sequence', 'snapshot',
    'editId', 'auditId', 'process', 'state', 'action', 'delivery', 'testing', 'evidence']) ||
    typeof note.reference !== 'string' || !/^[A-Z]{3}-[1-9][0-9]{0,5}$/.test(note.reference) ||
    note.platform !== profile.platform || note.tenant !== tenant || note.project !== project ||
    note.ticket !== review.artifact.scope.ticket || note.sequence !== e.sequence ||
    note.snapshot !== e.snapshot || note.editId !== e.editId || note.auditId !== e.auditId || note.evidence !== e.digest)
    return blocked('企业定义与本次来源、部署或修订无法对应。请补齐同一范围的定义和审计引用。');
  if (note.process !== rule.process || note.state !== rule.state || note.action !== rule.action)
    return blocked('企业定义与原生流程冲突。请核实该状态及审计动作是否确认交付计划。');
  if (note.delivery !== rule.field || note.testing !== (rule.field === 'shipOn' ? 'plannedDate' : 'shipOn'))
    return blocked('定义与编辑字段冲突。请核实哪个日期是交付计划，哪个用于测试。');

  const changes = review.changes.map(change => change.key + ' 从 ' + change.before + ' 改为 ' + change.after);
  detail.push('企业定义 ' + note.reference + ' 确认上述流程与审计动作。' + rule.field + ' 是正式交付计划，' +
    note.testing + ' 用于测试。只提取本次计划变更，不推断原始排期或实际完成。');
  detail.push(modeLabel[review.mode] + ' · ' + (review.baseline ?
    review.baseline + (changes.length ? '，' + changes.join('，') + '。原规则无法解释这次编辑。' : '，规则无需修改。') :
    '该组织没有内置规则，沿用公共读取与映射组件。'));
  const text = canonicalJsonText(review.artifact);
  return { phase: 'ready', detail, field: rule.field, mode: review.mode, text, pin: review.pin } as const;
}
