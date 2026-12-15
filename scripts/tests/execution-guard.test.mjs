import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { execute, freshState, gitTransport, reviewExecutionState } from '../execution-guard.mjs';

const base='a'.repeat(40), head='b'.repeat(40), digest='c'.repeat(64);
const request={taskId:'TASK-1',owner:'worker',attempt:'attempt-1',authorizationRevision:'auth-1'};
function fixture(){
  let state=freshState(), now=Date.parse('2026-12-11T00:00:00Z'), remote=null, pushes=0, busy=false;
  const a={...request,issue:52,state:'active',base,branch:'governance/gate-sandbox-test',expiresAt:'2099-01-01',
    taskSha256:digest,writeScope:['src/'],maxPublishes:2,maxSeconds:60};
  const policy={repository:'LordVenatagon/dsh-worknerve',policyRevision:'policy-1',state:'active',
    expiresAt:'2099-01-01',maxTasks:1,maxSeconds:120,admissions:[a]};
  const io={now:()=>now,loadPolicy:()=>structuredClone(policy),loadState:()=>structuredClone(state),
    saveState:(s)=>{state=structuredClone(s);},base:()=>base,head:()=>remote,taskHash:()=>digest,
    changedPaths:()=>['src/a.ts'],previousExecutionStopped:()=>false,
    push:(_branch,_old,h)=>{pushes++;remote=h;},
    exclusive:async(fn)=>{if(busy)throw Error('busy');busy=true;try{return await fn();}finally{busy=false;}}};
  return {io,policy,a,get state(){return state;},get pushes(){return pushes;},advance:()=>{now+=61_000;}};
}
const act=(f,action,extra={})=>execute(f.io,{...request,action,...extra});
test('single claim, scoped publish, delivery and durable stop; no automatic restart',async()=>{
  const f=fixture();
  assert.equal((await act(f,'claim')).state,'claimed');
  await assert.rejects(act(f,'claim'),/claimed/);
  await assert.rejects(act(f,'resume'),/Resume/);
  assert.equal((await act(f,'publish',{head})).state,'published');
  await assert.rejects(act(f,'complete'),/prior process/);
  f.io.previousExecutionStopped=()=>true;
  assert.equal((await act(f,'complete')).state,'delivered');
  assert.equal((await act(f,'stop')).state,'stopped');
  await assert.rejects(act(f,'claim'),/Stopped/);
  assert.equal(f.pushes,1);
});
test('pause, wrong owner/attempt, task changes, scope, expired budget and changed authorization deny actual transport',async()=>{
  for(const mutate of [
    f=>{f.a.state='paused';},f=>{f.a.attempt='attempt-2';},f=>{f.a.owner='other';},
    f=>{f.io.taskHash=()=> 'd'.repeat(64);},f=>{f.io.changedPaths=()=>['src/a.ts','outside.txt'];},
    f=>{f.advance();},f=>{f.io.changedPaths=()=>{f.policy.policyRevision='policy-2';return ['src/a.ts'];};},
    f=>{f.io.head=()=> 'd'.repeat(40);},
  ]){
    const f=fixture();await act(f,'claim');mutate(f);
    await assert.rejects(act(f,'publish',{head}));assert.equal(f.pushes,0);
  }
});
test('uncertain publication persists intent, no replay or second write',async()=>{
  const f=fixture();await act(f,'claim');
  f.io.push=()=>{throw Error('timeout after transport');};
  await assert.rejects(act(f,'publish',{head}));
  assert.equal(f.state.pending.head,head);
  await assert.rejects(act(f,'publish',{head}),/unreconciled/);
  await assert.rejects(act(f,'resume'),/unreconciled/);
});
test('overlapping claim cannot create a second owner',async()=>{
  const f=fixture();const a=act(f,'claim'),b=act(f,'claim');
  const results=await Promise.allSettled([a,b]);
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
});
test('real Git isolated repository: guard publication, every-commit scope, durable stop and stale ref CAS',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'wn-guard-'));
  const work=join(dir,'work'),remote=join(dir,'remote.git'),store=join(dir,'trusted.git');
  const git=(cwd,...args)=>{const r=spawnSync('git',args,{cwd,encoding:'utf8'});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
  try{
    mkdirSync(work);git(dir,'init','--bare',remote);git(work,'init','-b','main');
    git(work,'config','user.name','Fixture');git(work,'config','user.email','fixture@example.invalid');
    mkdirSync(join(work,'src'));writeFileSync(join(work,'src','a.ts'),'0');git(work,'add','.');git(work,'commit','-m','base');
    const b=git(work,'rev-parse','HEAD');git(work,'push',remote,'main');
    writeFileSync(join(work,'src','a.ts'),'1');git(work,'commit','-am','candidate');const h=git(work,'rev-parse','HEAD');
    writeFileSync(join(work,'outside.txt'),'forbidden');git(work,'add','.');git(work,'commit','-m','outside');
    git(work,'rm','outside.txt');git(work,'commit','-m','revert');const h2=git(work,'rev-parse','HEAD');
    git(dir,'clone','--bare',work,store);
    const t=gitTransport(store,remote),name='governance/gate-sandbox-fixture';
    assert.equal(t.base(),b);assert.equal(t.head(name),null);
    assert.deepEqual(t.changedPaths(b,null,h),['src/a.ts']);
    assert.equal(t.changedPaths(b,h,h2).includes('outside.txt'),true);
    const path=join(dir,'state.json');
    writeFileSync(path,JSON.stringify(freshState()));
    const f=fixture();f.a.base=b;f.a.branch=name;
    const io={...f.io,...t,loadState:()=>JSON.parse(readFileSync(path,'utf8')),
      saveState:(state)=>writeFileSync(path,JSON.stringify(state))};
    const op=(action,extra={})=>execute(io,{...request,action,...extra});
    assert.equal((await op('claim')).state,'claimed');
    assert.equal((await op('publish',{head:h})).state,'published');
    assert.equal(t.head(name),h);
    await assert.rejects(op('publish',{head:h2}),/scope/);
    assert.equal(t.head(name),h);
    await op('stop');
    const reopened={...io,loadState:()=>JSON.parse(readFileSync(path,'utf8'))};
    await assert.rejects(execute(reopened,{...request,action:'publish',head:h2}),/Stopped/);
    assert.equal(t.head(name),h);
    assert.throws(()=>t.push(name,null,h2),/Git operation/);
    assert.equal(t.head(name),h);
    assert.throws(()=>t.push('main',b,h2),/Invalid publication/);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test('task stop is durable, retains slot, and a different head cannot reuse the publication state',async()=>{
  const f=fixture();await act(f,'claim');await act(f,'publish',{head});
  // The state inspection uses wall clock: align fixture timestamps solely for this test.
  const state=structuredClone(f.state);state.tasks['task:TASK-1'].startedAt=Date.now();
  assert.ok(reviewExecutionState(state,f.a,head));
  assert.equal(reviewExecutionState(state,f.a,'d'.repeat(40)),null);
  await act(f,'stop-task');
  await assert.rejects(act(f,'publish',{head:'d'.repeat(40)}),/inactive/);
  assert.equal(f.state.tasks['task:TASK-1'].state,'stopped');
  assert.equal(reviewExecutionState(f.state,f.a,head),null);
});

test('malformed or missing identity fields cannot admit a task',async()=>{
  const f=fixture();delete f.a.owner;
  await assert.rejects(act(f,'claim',{owner:undefined}));
  assert.equal(Object.keys(f.state.tasks).length,0);
});
