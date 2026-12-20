import { randomUUID } from 'node:crypto';
import { readCurrentProject } from './github-broker.mjs';

// Authorization is initiated by the owner on the launcher's inherited
// terminal. A Web request, page or tool cannot start a gh process. Only one
// fixed plan can consume one read permit. No child-provided query is used.
export function githubConsole(child, history = false) {
  let permit, controller, earliest = 0;
  const commands = new Map();
  const messages = {
    updated:'读取完成，工作台可核对本次观察。', unchanged:'已重新核对，来源没有变化。',
    current:'已授权，可读取。', locked:'未连接，请先核对账号与范围，再输入 authorize。',
    revoked:'已撤权，工作台与后续会话读取已关闭。', stopped:'已停止。',
    busy:'上次读取仍在进行。', unavailable:'读取未通过，内容已隐藏。请检查 gh 账号、范围、网络和额度后重新授权。'
  };
  const show = key => {
    const status = Object.hasOwn(messages,key) ? key : 'unavailable';
    console.log('GitHub ' + status + '　' + messages[status]);
  };
  const stop = () => {
    permit = undefined;
    controller?.abort();
    controller = undefined;
  };
  child.on('message', async message => {
    if (message?.type === 'github-status' && commands.has(message.id)) {
      commands.delete(message.id);
      if (message.id === permit?.command) stop();
      show(message.result);
      return;
    }
    if (message?.type === 'github-cancel' && permit?.read === message.id) return stop();
    if (message?.type !== 'github-read' || !permit || permit.read || !child.connected ||
        typeof message.id !== 'string' || !/^[a-f0-9-]{36}$/.test(message.id)) return;
    permit.read = message.id;
    const active = controller = new AbortController();
    let value;
    try {
      if (!Array.isArray(message.tracked) || message.tracked.length > (history ? 251 : 151) ||
          message.tracked.some(id=>typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id))) throw Error();
      value = await readCurrentProject(active.signal, message.tracked, first => {
        if (active.signal.aborted || !child.connected || permit?.read !== message.id) return;
        child.send({ type:'github-baseline', id:message.id, value:first },()=>{});
        console.log('GitHub actions　已核对事项和字段。首次连接可先打开需求动态，正在核对 CI。');
      }, history);
    } catch {
      // No output, error body or service diagnostics are forwarded.
      earliest = Date.now() + 60000;
    }
    if (!active.signal.aborted && child.connected && permit?.read === message.id)
      child.send({ type:'github-batch', id:message.id, value },()=>{});
  });
  child.on('close',stop);
  return {
    close:stop,
    line(action) {
      if (!['authorize','refresh','revoke','status'].includes(action)) return console.log('可用命令 authorize / refresh / status / revoke / q');
      if (!child.connected) return;
      const id = randomUUID();
      if (action === 'revoke') stop();
      if (action === 'authorize' || action === 'refresh') {
        if (permit) return show('busy');
        if (Date.now() < earliest) return console.log('GitHub wait　请稍后再试，避免重复读取。');
        earliest = Date.now() + 10000;
        permit = {command:id};
        console.log('GitHub reading　正在核对授权和来源…');
      }
      commands.set(id,action);
      child.send({ type:'github-control', action, id },()=>{});
    }
  };
}
