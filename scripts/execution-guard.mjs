import { createHash } from 'node:crypto';
import { closeSync, fsyncSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const repository = 'LordVenatagon/dsh-worknerve';
const remote = 'https://github.com/' + repository + '.git';
const sha = /^[a-f0-9]{40}$/;
const id = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,100}$/;
const branch = /^governance\/gate-sandbox-[a-z0-9-]+$/;
const validId = (v) => typeof v === 'string' && id.test(v);
const validSha = (v) => typeof v === 'string' && sha.test(v);
const validBranch = (v) => typeof v === 'string' && branch.test(v);
const positive = (n) => Number.isSafeInteger(n) && n > 0;
const die = (m) => { throw new Error(m); };
const hash = (v) => createHash('sha256').update(v).digest('hex');
const safePath = (p) => typeof p === 'string' && /^[A-Za-z0-9_.\/-]+$/.test(p)
  && !p.startsWith('/') && p.replace(/\/$/, '').split('/').every((v) => v && v !== '.' && v !== '..');
const inScope = (p, scope) => scope.some((s) => s.endsWith('/') ? p.startsWith(s) : p === s);
const same = (a,b) => JSON.stringify(a) === JSON.stringify(b);
const expired = (date, now) => !Number.isFinite(Date.parse(date)) || Date.parse(date) <= now;

// One trusted coordinator, one writer. This module is not an Agent-facing shell,
// scheduler, or a substitute for OS/credential isolation. The CLI only publishes
// an explicitly admitted pilot branch, and never merges or writes main.
export function admission(policy, request, now) {
  if (policy?.repository !== repository || !validId(policy.policyRevision)
    || policy.state !== 'active' || expired(policy.expiresAt, now)
    || !Array.isArray(policy.admissions)) die('Policy stopped or unavailable');
  const rows = policy.admissions.filter((a) => a.taskId === request.taskId);
  const a = rows[0];
  if (rows.length !== 1 || a.state !== 'active' || expired(a.expiresAt, now)
    || !validId(a.taskId) || !validId(a.owner) || !validId(a.attempt) || !validId(a.authorizationRevision)
    || !positive(a.issue) || !validSha(a.base) || !validBranch(a.branch)
    || a.owner !== request.owner || a.attempt !== request.attempt || a.authorizationRevision !== request.authorizationRevision
    || !/^[a-f0-9]{64}$/.test(a.taskSha256) || !Array.isArray(a.writeScope) || !a.writeScope.length
    || !a.writeScope.every(safePath) || !positive(a.maxPublishes) || !positive(a.maxSeconds)
    || !positive(policy.maxTasks) || !positive(policy.maxSeconds)) die('Admission invalid, expired or mismatched');
  return a;
}
const identity = (a) => ({owner:a.owner, attempt:a.attempt, authorizationRevision:a.authorizationRevision,
  issue:a.issue, branch:a.branch, base:a.base, taskSha256:a.taskSha256, writeScope:a.writeScope,
  maxPublishes:a.maxPublishes, maxSeconds:a.maxSeconds});
export function freshState() {
  return { version: 1, stopped: false, startedAt: null, tasks: {}, pending: null };
}
function validateState(s) {
  if (s?.version !== 1 || typeof s.stopped !== 'boolean' || !s.tasks || typeof s.tasks !== 'object'
    || Array.isArray(s.tasks) || (s.startedAt !== null && !Number.isFinite(s.startedAt))
    || !Object.hasOwn(s, 'pending')) die('Invalid durable state');
  return s;
}
const keyOf = (taskId) => 'task:' + taskId;
export function reviewExecutionState(state, a, head) {
  try {
    validateState(state);
    const task = state.tasks[keyOf(a.taskId)];
    return !state.stopped && !state.pending && ['active','delivered'].includes(task?.state)
      && validSha(head) && task.head === head && same(task.identity, identity(a))
      && Date.now() < task.startedAt + a.maxSeconds * 1000
      ? { startedAt: task.startedAt, identity: task.identity } : null;
  } catch { return null; }
}

// io is trusted: owns durable state, lock and the sole publication credential.
// Policy edits/stop commands must be serialized by the same lock. An interrupted
// operation retains its intent; no timer or new attempt clears it automatically.
export async function execute(io, request) {
  return io.exclusive(async () => {
    const s = validateState(await io.loadState());
    if (request.action === 'stop') {
      s.stopped = true;
      s.stopReason = 'operator_stop';
      await io.saveState(s);
      return { state:'stopped', pending:!!s.pending };
    }
    if (request.action === 'stop-task') {
      const task = s.tasks[keyOf(request.taskId)];
      if (!task || task.identity.owner !== request.owner || task.identity.attempt !== request.attempt
        || task.identity.authorizationRevision !== request.authorizationRevision) die('Wrong task stop target');
      task.state = 'stopped';
      // Retain the writer slot until actual native process termination is proven.
      await io.saveState(s);
      return {state:'task-stopped',taskId:request.taskId};
    }
    if (s.stopped || s.pending) die('Stopped or unreconciled operation; no automatic restart');
    const now = io.now(), policy = await io.loadPolicy();
    const a = admission(policy, request, now), k = keyOf(a.taskId);
    const t = s.tasks[k];
    if (s.startedAt !== null && now >= s.startedAt + policy.maxSeconds * 1000) die('Execution budget exhausted');
    const live = Object.values(s.tasks).filter((x) => ['active','stopped'].includes(x.state));
    if (request.action === 'claim') {
      if (t || live.length || Object.keys(s.tasks).length >= policy.maxTasks) die('Already claimed, writer busy or budget exhausted');
      if (await io.base() !== a.base || await io.taskHash(a.issue) !== a.taskSha256) die('Current base or task changed');
      const remoteHead = await io.head(a.branch);
      if (remoteHead !== null && !validSha(remoteHead)) die('Unverified branch');
      // Do not claim an existing branch as a new attempt. Recovery must be explicit.
      if (remoteHead !== null) die('Existing branch requires reconciliation');
      const current = await io.loadPolicy(), again = admission(current,request,io.now());
      if (current.policyRevision !== policy.policyRevision || !same(identity(a),identity(again))) die('Admission changed during claim');
      s.startedAt ??= now;
      s.tasks[k] = { identity:identity(a), state:'active', startedAt:now, publishes:0, head:null };
      await io.saveState(s);
      return {state:'claimed', taskId:a.taskId, attempt:a.attempt};
    }
    if (!t || t.state !== 'active' || !same(t.identity, identity(a))
      || now >= t.startedAt + a.maxSeconds * 1000) die('Old or inactive attempt');
    if (request.action === 'complete') {
      // Only release the coordinator's slot; not Task Accepted or stage exit.
      // No cleanup of worktrees or unpushed files is inferred.
      if (!t.head || await io.head(a.branch) !== t.head || !await io.previousExecutionStopped(a)) die('Unreconciled delivery or prior process still unverified');
      t.state = 'delivered';
      await io.saveState(s);
      return {state:'delivered', head:t.head};
    }
    if (request.action === 'resume') {
      // Explicit same-attempt continuation after the coordinator proves no old
      // process is alive; a crash with pending publication requires manual reconciliation.
      if (await io.base() !== a.base || await io.head(a.branch) !== t.head
        || await io.taskHash(a.issue) !== a.taskSha256 || !await io.previousExecutionStopped(a)) die('Resume cannot be established');
      return {state:'resumable', head:t.head, attempt:a.attempt};
    }
    if (request.action !== 'publish' || !validSha(request.head) || t.publishes >= a.maxPublishes) die('Operation denied');
    const before = await io.head(a.branch);
    if (before !== t.head || request.head === before || await io.base() !== a.base
      || await io.taskHash(a.issue) !== a.taskSha256) die('Stale base, task or branch');
    const changed = await io.changedPaths(a.base, before, request.head);
    if (!Array.isArray(changed) || !changed.length || !changed.every((p) => safePath(p) && inScope(p,a.writeScope))) die('Write scope exceeded');
    // Re-read trusted inputs after potentially lengthy inspection. Do not use
    // PR/Issue labels as authorization. Local stop uses this same exclusive lock.
    const current = await io.loadPolicy(), time = io.now(), again = admission(current, request,time);
    if (current.policyRevision !== policy.policyRevision || !same(identity(a),identity(again))
      || time >= t.startedAt + a.maxSeconds * 1000 || time >= s.startedAt + current.maxSeconds * 1000
      || await io.base() !== a.base || await io.head(a.branch) !== before
      || await io.taskHash(a.issue) !== a.taskSha256) die('Authorization or revision changed');
    // Durable intent before the irreversible operation. A timeout/crash/ambiguous
    // response blocks all later writes until a trusted operator reconciles it.
    s.pending = {taskId:a.taskId, attempt:a.attempt, branch:a.branch, before, head:request.head};
    t.publishes++;
    await io.saveState(s);
    await io.push(a.branch,before,request.head);
    if (await io.head(a.branch) !== request.head) die('Publication not confirmed');
    t.head = request.head;
    s.pending = null;
    await io.saveState(s);
    return {state:'published',head:t.head};
  });
}

export function gitTransport(store, destination, target = 'main') {
  // Trusted, separately owned bare object store. No candidate Git config,
  // hooks, working tree, arbitrary arguments or candidate code is executed.
  const env = {...process.env, GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:process.platform === 'win32'?'NUL':'/dev/null',
    GIT_TERMINAL_PROMPT:'0', GIT_NO_REPLACE_OBJECTS:'1'};
  for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|COMMON_DIR|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG_COUNT|CONFIG_KEY_|CONFIG_VALUE_|CONFIG_PARAMETERS|SSH|PROXY_COMMAND|EXEC_PATH)/.test(k)) delete env[k];
  const git = (args, allowMissing = false) => {
    const r = spawnSync('git',['--git-dir='+store,'-c','core.hooksPath='+resolve(store,'disabled-hooks'),
      '-c','protocol.ext.allow=never','-c','push.followTags=false',...args], {env,encoding:'utf8',timeout:30_000,maxBuffer:2_000_000,windowsHide:true});
    if (allowMissing && r.status === 2) return null;
    if (r.status !== 0 || r.error) die('Git operation failed or uncertain');
    return r.stdout;
  };
  if (git(['rev-parse','--is-bare-repository']).trim() !== 'true') die('Trusted bare store required');
  const ref = (name) => 'refs/heads/'+name;
  const get = (name) => {
    const out = git(['ls-remote','--exit-code','--refs',destination,ref(name)],true);
    if (out === null) return null;
    const [h,r] = out.trim().split('\t');
    if (!sha.test(h) || r !== ref(name)) die('Unverified ref');
    return h;
  };
  return {
    base:()=>get(target),
    head:(name)=>{if(!validBranch(name))die('Non-pilot branch');return get(name);},
    changedPaths:(base,old,head)=>{
      if (![base,head,...(old?[old]:[])].every((v)=>validSha(v))) die('Invalid commit');
      git(['merge-base','--is-ancestor',base,head]);
      if (old) git(['merge-base','--is-ancestor',old,head]);
      const commits=git(['rev-list','--max-count=65',base+'..'+head]).trim().split('\n').filter(Boolean);
      if (!commits.length || commits.length>64) die('Commit limit');
      const result=[];
      for (const commit of commits) {
        const parents=git(['rev-list','--parents','-n','1',commit]).trim().split(' ');
        if (parents.length!==2) die('Only linear candidate history is admitted');
        result.push(...git(['diff-tree','--no-commit-id','-r','--no-renames','--name-only','-z',parents[1],commit,'--']).split('\0').filter(Boolean));
      }
      return [...new Set(result)];
    },
    push:(name,old,head)=>{
      if(!validBranch(name)||!validSha(head)||(old!==null&&!validSha(old)))die('Invalid publication');
      if (old) git(['merge-base','--is-ancestor',old,head]);
      git(['push','--porcelain','--force-with-lease='+ref(name)+':'+(old??''),destination,head+':'+ref(name)]);
    },
  };
}

function outside(file) {
  const p=realpathSync(file), checkout=realpathSync(fileURLToPath(new URL('..',import.meta.url)));
  if(p===checkout||p.startsWith(checkout+sep))die('Trusted state/store must be outside checkout');
  return p;
}
function durableWrite(path,state) {
  const temp=path+'.next';
  const fd=openSync(temp,'wx',0o600);
  try {writeFileSync(fd,JSON.stringify(state)+'\n');fsyncSync(fd);} finally {closeSync(fd);}
  renameSync(temp,path);
  // Directory sync is supported on POSIX. Windows durability under power loss
  // remains a pilot prerequisite, not inferred from rename.
  if(process.platform!=='win32'){const dir=openSync(dirname(path),'r');try{fsyncSync(dir);}finally{closeSync(dir);}}
}
async function main() {
  const [policyPath,requestPath]=process.argv.slice(2);
  if(!policyPath||!requestPath)die('Usage: execution-guard.mjs <trusted-policy.json> <trusted-request.json>');
  const policyFile=outside(policyPath), request=JSON.parse(readFileSync(outside(requestPath),'utf8'));
  const loadPolicy=()=>JSON.parse(readFileSync(policyFile,'utf8'));
  const cfg=loadPolicy(), dir=outside(cfg.executionDir), store=outside(cfg.objectStore);
  const statePath=resolve(dir,'execution-state.json'), lock=resolve(dir,'execution.lock');
  // State is initialized explicitly by the trusted operator, not after a missing
  // file or failed read. The CLI never creates replacement state on restart.
  const transport=gitTransport(store,remote);
  const taskHash=async(number)=>{
    const token=process.env.WORKNERVE_TASK_READ_TOKEN;
    if(!token||!positive(number))die('Task read unavailable');
    const r=await fetch('https://api.github.com/repos/'+repository+'/issues/'+number,{redirect:'error',
      signal:AbortSignal.timeout(10_000),headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','User-Agent':'WorkNerve-guard'}});
    if(!r.ok)die('Task unavailable');
    const task=await r.json();
    if(task.number!==number||task.pull_request||task.state!=='open'||typeof task.body!=='string')die('Invalid task');
    return hash(task.body);
  };
  const result=await execute({
    ...transport,now:()=>Date.now(),loadPolicy,loadState:()=>JSON.parse(readFileSync(statePath,'utf8')),
    saveState:(s)=>durableWrite(statePath,s),taskHash,
    // Real native session termination must be separately demonstrated. Do not
    // accept a caller's boolean or automatically reclaim a live attempt.
    previousExecutionStopped:()=>false,
    exclusive:async(fn)=>{mkdirSync(lock);try{return await fn();}finally{rmdirSync(lock);}},
  },request);
  console.log(JSON.stringify(result));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(()=>{console.error('Execution guard denied or publication uncertain; reconcile trusted state.');process.exitCode=1;});
}
