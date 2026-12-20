// The isolated DSH process never receives gh's environment, account store,
// terminal or a general proxy. Only this trusted parent can start a fixed read.
import { spawn } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { githubReadBudget, readGithub } from '../packages/dsh-plugin/src/backend/github-source.ts';

const binary = 'C:\\Program Files\\GitHub CLI\\gh.exe';
const unavailable = () => Error('unavailable');

async function request(input, lifetime) {
  if (process.platform !== 'win32' || (await realpath(binary)).toLowerCase() !== binary.toLowerCase())
    throw unavailable();
  const { SystemRoot, APPDATA, USERPROFILE, LOCALAPPDATA } = process.env;
  if (!SystemRoot || !APPDATA || !USERPROFILE || !LOCALAPPDATA) throw unavailable();
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(githubReadBudget.requestMs)]);
  const args = ['api','--hostname','github.com','--method'];
  const graphql = typeof input.query === 'string';
  if (graphql) args.push('POST','graphql','--input','-');
  else {
    if (!/^[0-9a-f]{40}$/.test(input.sha) || ![1,2].includes(input.page)) throw unavailable();
    args.push('GET','repos/LordVenatagon/dsh-worknerve/actions/runs?per_page=100&head_sha=' + input.sha + '&page=' + input.page);
  }
  signal.throwIfAborted();
  return new Promise((resolve,reject) => {
    const child = spawn(binary, args, {
      cwd:join(SystemRoot,'System32'), shell:false, windowsHide:true, signal,
      stdio:['pipe','pipe','ignore'],
      env:{ SystemRoot, APPDATA, USERPROFILE, LOCALAPPDATA, PATH:join(SystemRoot,'System32'),
        GH_HOST:'github.com', GH_PROMPT_DISABLED:'1', GH_NO_UPDATE_NOTIFIER:'1', GH_NO_EXTENSION_UPDATE_NOTIFIER:'1',
        GH_PAGER:'', NO_COLOR:'1', GIT_TERMINAL_PROMPT:'0' }
    });
    const fail = () => { child.kill(); reject(unavailable()); };
    const chunks = [];
    let bytes = 0;
    child.on('error', () => reject(unavailable()));
    child.stdin.on('error', fail);
    child.stdout.on('error', fail);
    child.stdout.on('data', chunk => {
      if ((bytes += chunk.length) > 3 * 1024 * 1024) return fail();
      chunks.push(chunk);
    });
    child.on('close', code => {
      if (code || signal.aborted || bytes === 0) return reject(unavailable());
      try { resolve(JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(Buffer.concat(chunks)))); }
      catch { reject(unavailable()); }
    });
    child.stdin.end(graphql ? JSON.stringify(input) : undefined);
  });
}

export async function readCurrentProject(lifetime, tracked = [], baseline, history = false) {
  const signal = AbortSignal.any([lifetime, AbortSignal.timeout(githubReadBudget.totalMs)]);
  try { return await readGithub(request,signal,tracked,baseline,history); }
  catch { throw unavailable(); }
}
