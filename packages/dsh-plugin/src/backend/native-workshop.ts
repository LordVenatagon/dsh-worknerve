import type { VerifiedSession } from '@worknerve/contracts/nextgen';
import { registerTurnTool } from './native-agent.ts';

export const workshopTool = 'worknerve_schedule_workshop';
const unavailable = '本轮未取得接入工程凭单。请在独立的接入演练中重新查询进度。';

// Never hand arbitrary chat, credentials or model-supplied arguments to the
// launcher. An unrecognized or multi-block request cannot freeze anything.
function intent(text: string) {
  const inspect = /^核对 (orchid|cedar|linden)( 对照)?$/.exec(text);
  if (inspect) return { action: 'inspect', key: inspect[1] + (inspect[2] ? '-alternate' : '') };
  const freeze = /^冻结 (shipOn|plannedDate)$/.exec(text);
  if (freeze) return { action: 'freeze', field: freeze[1] };
  switch (text) {
    case '补证': return { action: 'supplement' };
    case '停止': return { action: 'stop' };
    case '进度': case '依据': return { action: 'status' };
    case '重试验证': return { action: 'retry' };
    case '核对 缺证': return { action: 'inspect', key: 'missing' };
    case '核对 冲突': return { action: 'inspect', key: 'conflict' };
    default: return { action: 'help' };
  }
}

type Request = { address: VerifiedSession; choice: ReturnType<typeof intent>; live(): boolean };
export function registerWorkshop(ctx: any, trial: {
  provider: string; model: string; namespace: string;
  available(): boolean;
  accepts(path: string): boolean;
  install(ctx: any, receive: (session: string, call: string, receipt: string) => Request | undefined): void;
}) {
  const tools = registerTurnTool<number, Request>(ctx, trial, {
    name: workshopTool, description: '核对本轮明确选择的合成排期证据，只有明确选择字段后才可冻结候选。',
    receipt: '本轮工程凭单 ', unavailable,
    open(address) {
      const valid = () => trial.accepts(ctx.workspaceRegistry.get(address.workspaceId)?.path);
      if (!valid()) return;
      // A queued answer can never confirm a candidate shown after enqueue.
      let revision = 0;
      return {
        valid, observing: valid,
        admission: () => valid() ? revision : undefined,
        begin(seq, turn, admitted) {
          if (admitted !== revision || !valid() || !Number.isSafeInteger(seq) || !Number.isSafeInteger(turn)) return;
          let choice: Request['choice'] | undefined;
          return {
            select(text) { choice = intent(text); },
            issue: () => !!choice && valid(),
            receive(live) {
              if (!choice || !live()) return;
              revision++;
              return { address, choice, live };
            },
            end() { revision++; }
          };
        }
      };
    }
  });
  // On first use, installed DSH creates the Agent before committing
  // membership. Admit only at the actual enqueue, never from Turn history.
  ctx.on('session/event', (session: any, event: any) => {
    if (event.type !== 'agent/inbox/spliced' || !event.data.inserted?.length) return;
    const agent = ctx.agents.get(session.id);
    if (agent?.session === session) tools.attach(agent, event);
  });
}
