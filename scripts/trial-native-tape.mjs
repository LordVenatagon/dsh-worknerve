// Shared by the two mutually exclusive native profiles. A single installed
// SDK adapter is the only destination. No provider URL or fallback exists.
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const home = process.env.DSH_HOME;
const archive = join(dirname(process.execPath), 'resources', 'app.asar', 'dsh');
const fromHost = createRequire(join(archive, 'package.json'));
const provider = 'worknerve-local-tape';
const model = 'fixed-responses';
function namespace() {
  if (!globalThis.worknerveOffline || !home || realpathSync(home) !== home) throw Error('Isolated launcher required');
  const files = [home, join(home, 'sessions'), join(home, '.worknerve-dsh-trial.json')];
  const identity = files.map((file, i) => {
    const s = lstatSync(file, { bigint: true });
    if (realpathSync(file) !== file || !s.ino || (i === 2 ? !s.isFile() : !s.isDirectory()))
      throw Error('Unrecognized trial store');
    return [s.dev, s.ino, s.birthtimeNs].join('-');
  });
  return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
}
function* recording(tool, render) {
  // The host may suspend this generator after opening a block. Redeem the
  // live one-use receipt only when handing off its first and only text.
  yield { type: 'block-start', index: 0, blockType: render ? 'text' : 'tool-call' };
  const block = render === undefined
    ? { type: 'tool-call', id: randomUUID(), name: tool, arguments: '{}' } : { type: 'text', text: render() };
  yield block.type === 'text' ? { type: 'text-delta', index: 0, text: block.text }
    : { type: 'tool-call-delta', index: 0, id: block.id, name: tool, argumentsDelta: '{}' };
  yield { type: 'block-end', index: 0, block };
  yield { type: 'usage', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } };
  yield { type: 'finish', reason: { kind: block.type === 'text' ? 'stop' : 'tool-calls' } };
}

let LlmAdapter;
export async function loadSdk() {
  const sdk = fromHost.resolve('@deepseek-ai/dsh-llm');
  if (!sdk.startsWith(join(archive, 'node_modules') + sep)) throw Error('Installed DSH SDK required');
  ({ LlmAdapter } = await import(pathToFileURL(sdk).href));
}

export function createTape(tool, label, summary, prepare) {
  const bridge = {
    provider, model, namespace: namespace(),
    available() { try { return namespace() === bridge.namespace; } catch { return false; } },
    install(ctx, receive) {
      class Offline extends LlmAdapter {
        async listModels(p) { return [{ id: model, name: label, provider: p }]; }
        async *stream(req) {
          const last = req.messages?.at(-1);
          if (req.provider === provider && req.model === model && !req.purpose && req.sessionId && bridge.available() &&
              req.tools?.length === 1 && req.tools[0].name === tool) {
            if (last?.role === 'user') return yield* recording(tool);
            if (last?.role === 'tool' && last.content?.length === 1 && last.content[0].type === 'text') {
              const take = accept => receive(req.sessionId, last.toolCallId, last.content[0].text, accept);
              const render = prepare ? await prepare(take()) : () => {
                // Rendering is synchronous and private to this receiver.
                // Do not advance the cursor if formatting, delivery or
                // the final authority check fails after block-start.
                let text;
                const accepted = take(facts => {
                  text = summary(facts);
                  return typeof text === 'string' && text.length > 0;
                });
                return accepted && text ? text : summary();
              };
              return yield* recording(tool, render);
            }
          }
          yield* recording(tool, () => summary());
        }
      }
      if (ctx.llm.listProviders().length) throw Error('Isolated provider required');
      ctx.llm.registerAdapter([provider], new Offline());
    }
  };
  return bridge;
}
