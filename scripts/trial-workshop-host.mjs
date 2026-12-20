// Installed only in the isolated workshop. The Host gets no source samples,
// validation fixtures, member policy or ambient shell access.
import { randomUUID } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { createTape, loadSdk } from './tape.js';
import { registerWorkshop, workshopTool } from './worknerve.js';

export const name = 'worknerve-workshop';
export const inject = ['agentLoop', 'agents', 'sessions', 'tools', 'sessionPersistence', 'workspaceRegistry', 'llm'];
const home = process.env.DSH_HOME;
const missing = () => '接入演练未取得本轮结果。请在原会话发送「进度」核对，未确认前请勿重复冻结。';
const bridge = createTape(workshopTool, '接入工程 · 固定响应', missing, prepare);
const original = bridge.available.bind(bridge);
bridge.available = () => {
  try {
    return process.connected && original() &&
      JSON.parse(readFileSync(join(home, '.worknerve-dsh-trial.json'), 'utf8')).workshop === true;
  } catch { return false; }
};
bridge.accepts = path => {
  try {
    return path === join(home, 'documents', 'deepseek-harness', 'default-workspace') &&
      realpathSync(path) === path && bridge.available();
  } catch { return false; }
};

function prepare(request) {
  if (!request?.live()) return missing;
  const { address, choice, live } = request;
  return new Promise(resolve => {
    const id = randomUUID();
    const timer = setTimeout(() => finish(), 8000);
    function finish(text) {
      clearTimeout(timer);
      process.off('message', reply);
      process.off('disconnect', abort);
      resolve(() => typeof text === 'string' && live() ? text : missing());
    }
    const abort = () => finish();
    function reply(message) {
      if (message?.id !== id) return;
      if (message.type === 'workshop-ready') {
        if (!live()) return finish();
        process.send({ type: 'workshop-commit', id }, error => { if (error) finish(); });
      }
      if (message.type === 'workshop-response') finish(message.text);
    }
    process.on('message', reply);
    process.once('disconnect', abort);
    process.send({ type: 'workshop-plan', id, address, choice }, error => { if (error) finish(); });
  });
}

export async function apply(ctx) {
  if (!bridge.available()) throw Error('Isolated workshop required');
  await loadSdk();
  registerWorkshop(ctx, bridge);
  process.on('message', message => {
    if (message === 'WORKNERVE_TRIAL_CLOSE') process.send('WORKNERVE_TRIAL_CLOSED');
  });
  console.log('WORKNERVE_DSH_WORKBENCH_READY');
}
