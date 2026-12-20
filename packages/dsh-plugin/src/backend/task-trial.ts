import type { TaskReaders } from '@worknerve/contracts/nextgen';

// Two independent local publishers share an external id and a display number.
// They provide material and assignment evidence only. The approved scope,
// source instance and presentation label belong to the trusted reader.
export const taskTrial: TaskReaders = {
  harbour(revision) {
    const task = { externalId: '209', number: 'TASK-209', incarnation: 'first', phase: 'PH-101-1', relation: 'release-1',
      withdrawn: revision === 4, title: revision < 3 ? '核对回退步骤' : '复核回退清单', state: 'active' };
    return { revision: 80 + revision, items: revision === 2 ? [] : [task] };
  },
  meadow(revision) {
    const replaced = revision >= 3;
    const corrected = revision === 4;
    return { revision: 12 + revision, items: [{
      externalId: '209', number: 'TASK-209', incarnation: replaced ? 'second' : 'first',
      phase: corrected ? 'PH-101-2' : 'PH-101-1', relation: corrected ? 'release-2' : 'release-1',
      withdrawn: false, state: 'ready',
      title: replaced ? '复核分批策略' : revision === 1 ? '核对交付范围' : '核对交付边界'
    }] };
  }
};
