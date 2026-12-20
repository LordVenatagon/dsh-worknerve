import type { TaskReadRequest, TaskSource, TaskSourceStatus } from '@worknerve/contracts/nextgen';

// Two independent local publishers share an external id and a display number.
// They provide material and assignment evidence only. The approved scope,
// source instance and presentation label belong to the trusted reader.
export const taskTrial = {
  harbour(revision: number) {
    const task = { externalId: '209', number: 'TASK-209', incarnation: 'first', phase: 'PH-101-1', relation: 'release-1',
      withdrawn: revision === 4, title: revision < 3 ? '核对回退步骤' : '复核回退清单', state: 'active' };
    return { revision: 80 + revision, items: revision === 2 ? [] : [task] };
  },
  meadow(revision: number) {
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

// These two local publishers own independent histories. A read is stable
// until the operator publishes a new record. Reconnecting never publishes.
function publisher(name: TaskSource, source: string) {
  const history = [1, 2, 3, 4].map(sample => taskTrial[name](sample));
  let index = 0, disconnected = false;
  return {
    restore(status?: TaskSourceStatus) {
      if (!status) return;
      const prior = history.findIndex(page => page.revision === status.revision);
      if (prior >= 0) index = prior;
      disconnected = status.state === 'unavailable';
    },
    update(operation: string) {
      if (operation === 'publish' && !disconnected && index + 1 < history.length) index++;
      if (operation === 'disconnect') disconnected = true;
      if (operation === 'reconnect') disconnected = false;
    },
    source,
    read({ after, unavailable }: TaskReadRequest) {
      if (disconnected) return unavailable();
      const prior = after === undefined ? -1 : history.findIndex(page => page.revision === after);
      if (after !== undefined && prior < 0) throw Error('Unrecognized task checkpoint');
      // On a v9 profile, the checkpoint predates source health metadata.
      if (prior > index) index = prior;
      return history[Math.min(index, prior + 1)];
    }
  };
}

export function createTaskTrial() {
  const readers = { harbour: publisher('harbour', '星港'), meadow: publisher('meadow', '青禾') };
  return {
    readers,
    restore(status?: readonly TaskSourceStatus[]) {
      for (const port of Object.values(readers)) port.restore(status?.find(row => row.source === port.source));
    },
    publish(action: string) {
      if (action === 'next') {
        for (const port of Object.values(readers)) port.update('publish');
        return;
      }
      const match = /^task-(harbour|meadow)-(publish|disconnect|reconnect)$/.exec(action);
      if (!match) throw Error('Unknown task trial operation');
      const name = match[1] as TaskSource;
      readers[name].update(match[2]);
      return name;
    }
  };
}
