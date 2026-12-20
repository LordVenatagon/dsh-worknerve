// Private engineering evidence for a synthetic Change Desk interpretation.
// No account permissions, approval records, business events or read cursors.
export type ReleaseEvidence = Readonly<{
  sequence: number; snapshot: string; editId: string; auditId: string;
  prior: string; date: string; occurredAt: string; observedAt: string; digest: string;
}>;
type Interpretation = Readonly<{ process: string; state: number; action: string; field: string }>;

export function changedTerms(baseline: Interpretation | null, proposal: Interpretation) {
  return (['process', 'state', 'action', 'field'] as const)
    .filter(key => baseline?.[key] !== proposal[key])
    .map(key => ({ key, before: baseline?.[key] ?? null, after: proposal[key] }));
}

// Compare only within a pinned source. An edit and an audit can share a
// spelling. Two edits, two audits or two snapshots cannot share an identity.
export function compareEvidence(history: readonly ReleaseEvidence[], next: ReleaseEvidence) {
  for (const item of history) {
    const conflict = (reason: keyof typeof questions) => ({ reason, againstSequence: item.sequence });
    if (item.sequence === next.sequence)
      return Object.keys(item).every(key => item[key as keyof ReleaseEvidence] === next[key as keyof ReleaseEvidence])
        ? 'repeat' : conflict('revision-conflict');
    if (item.snapshot === next.snapshot || item.editId === next.editId || item.auditId === next.auditId)
      return conflict('reused-id');
    // Source order is independent of capture submission order. Both timelines
    // can have ties, including instants written with different UTC offsets.
    const [earlier, later] = item.sequence < next.sequence ? [item, next] : [next, item];
    if (Date.parse(earlier.occurredAt) > Date.parse(later.occurredAt)) return conflict('event-order');
    if (Date.parse(earlier.observedAt) > Date.parse(later.observedAt)) return conflict('observation-order');
    if (earlier.sequence + 1 === later.sequence && earlier.date !== later.prior) return conflict('discontinuity');
  }
  return 'new';
}

// Never interpolate rejected records, free text, continuation tokens or
// caller-provided labels into diagnostics.
const questions = {
  scope: '请核对授权的合成组织、项目、读取账号和 R-101，是否每一页都属于同一范围？',
  shape: '请核对 change-desk/1 的原生字段与记录顺序，卡片、编辑和审计是否齐全？',
  pagination: '请核对该页的偏移量和上页续读标记，是否漏页、重页或形成循环？',
  edition: '请核对各页的修订号、快照和采集时刻，是否来自同一版？',
  coverage: '请提供完整的一版分页，最后一条审计之后是否还有多余页面？',
  workflow: '请核实卡片流程、状态与审计动作的组合，能否证明该流程已确认排期？',
  field: '请核实该次编辑修改的是 plannedDate 还是 shipOn，哪个字段代表正式交付计划？',
  date: '请核实编辑前后的计划日期是否有效，是否确实发生改期？',
  conflict: '请核对卡片当前值、编辑和审计记录中的字段及前后日期，哪份记录需要更正？',
  evidence: '请核实审计引用的编辑、动作、修订、原因和发生时刻，能否证明本次改期？',
  'revision-conflict': '同一修订出现不同原生内容。请核对原始快照和全部记录，哪份才是该次观察？',
  'reused-id': '不同修订复用了快照、编辑或审计标识。请核对来源中的唯一标识。',
  'event-order': '较新修订的审计发生时刻更早。请核实两版的审计时间、时区和来源修订顺序。',
  'observation-order': '较新修订的采集时刻更早。请核实两版的采集时间和时区，是否混入旧快照？',
  discontinuity: '相邻修订的改期前后值不衔接。请核实两次编辑是否属于同一排期。'
};

export function needsReview(reason: keyof typeof questions, sample: number, page?: number) {
  return { status: 'blocked', capability: 'schedule.read', reason, sample, page, question: questions[reason] } as const;
}

export function reviewLimits(rule: Interpretation, evidence: readonly ReleaseEvidence[]) {
  const continuous = evidence.every((item, i) => !i || item.sequence === evidence[i - 1].sequence + 1);
  const questions = [
    `请核实 ${rule.process}/${rule.state} 下的 ${rule.action} 是否确认交付计划，${rule.field} 是否为正式计划而非测试日期？`
  ];
  if (evidence.length === 1) questions.push('目前只观察到一版，尚无独立样本。能否用另一份原生修订交叉核对？');
  if (!continuous) questions.push('已观察的修订之间有缺口。能否补充中间版本以核实完整经过？');
  return {
    distinctEditions: evidence.length,
    coverage: evidence.length === 1 ? 'single' : continuous ? 'consecutive' : 'separate',
    humanReview: 'pending', independentValidation: 'not-run', questions
  } as const;
}
