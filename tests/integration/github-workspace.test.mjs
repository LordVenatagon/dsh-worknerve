// Synthetic responses only. No actual gh process, account or network in CI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';
import * as processes from 'node:child_process';
import * as files from 'node:fs/promises';
import { readCurrentProject } from '../../scripts/github-broker.mjs';
import { createNextGenWorkspaceRuntime as create } from '@worknerve/dsh-plugin/backend';
import { readGithub } from '../../packages/dsh-plugin/src/backend/github-source.ts';
import { mapGithub } from '../../packages/worknerve/src/domains/adapter/github.ts';

const repository = { id:'REPO', databaseId:1485374853, isPrivate:false, nameWithOwner:'LordVenatagon/dsh-worknerve' };
const at = '2030-01-01T08:00:00Z';
const fields = ['Planned Start','Planned End','Actual Start','Actual End','Status','Execution','Stage','Health'];
const signal = new AbortController().signal;
const head = 'a'.repeat(40), merge = 'b'.repeat(40);
function provider(edit=()=>{},history=false,{extraIssues=103,extraPulls=203,emptyHeads=0,members=1}={}) {
  const pageInfo = { hasNextPage:false };
  const viewer = { id:'OWNER', login:'LordVenatagon' };
  const project = { id:'PROJECT',number:1 };
  const base = { viewer,user:{ id:viewer.id,projectV2:project },repository };
  const root = { id:'ROOT',__typename:'Issue',number:2,title:'Synthetic goal',state:'OPEN',stateReason:null,
    createdAt:at,updatedAt:at,closedAt:null,repository,
    projectItems:{pageInfo,nodes:[{id:'ITEM',project},{id:'UNRELATED',project:{id:'OTHER'}}]} };
  const children = [4,37,801].map(number=>({...root, id:'C'+String(number).padStart(3,'0'),number,
    state:'CLOSED',stateReason:'COMPLETED',closedAt:at,projectItems:{pageInfo,nodes:[]}}));
  const defs = fields.map((name,i)=>({name,id:'FIELD'+i,dataType:i<4?'DATE':'SINGLE_SELECT'}));
  const pull = { __typename:'PullRequest',id:'PULL',number:808,title:'Synthetic change',pullState:'MERGED',
    isDraft:false,headRefOid:head,mergeCommit:{oid:merge},mergedAt:at,updatedAt:at,repository,
    body:'Refs #801 · Refs #2\nDo not interpret Refs #402 or print source text' };
  const item = { id:'ITEM',project,isArchived:false,content:root,
    ...Object.fromEntries(fields.map((_,i)=>['f'+i,i<4?null:{
      __typename:'ProjectV2ItemFieldSingleSelectValue',name:'private-example-'+i,optionId:'OPTION'+i,field:defs[i]
    }])) };
  let calls=0;
  const suite = (n,event,conclusion='SUCCESS')=>({
    repository:{...repository},status:'COMPLETED',conclusion,
    workflowRun:{resourcePath:'/LordVenatagon/dsh-worknerve/actions/runs/'+(50000000000+n),event,runAttempt:1,
      updatedAt:at,workflow:{databaseId:40+n,name:'Workflow '+n}}
  });
  const commit = (oid,nodes)=>({oid,checkSuites:{totalCount:nodes.length,pageInfo,nodes}});
  const page = (rows,start=0,size=100)=>{
    const nodes=rows.slice(start,start+size).map(({id,number})=>({id,number}));
    return {totalCount:rows.length,nodes,pageInfo:{hasNextPage:start+nodes.length<rows.length,endCursor:String(start+nodes.length)}};
  };
  const issues=[root], pulls=[pull], checks=new Map();
  if (history) {
    root.title='合成事项'.repeat(127);
    const issue=number=>({...children[0],id:'I'+String(number).padStart(4,'0'),number,title:'Issue '+number,
      stateReason:'NOT_PLANNED'});
    children.push(...[152,156,10,33].map(issue));
    issues.push(...children,...Array.from({length:extraIssues},(_,i)=>issue(2000+i)));
    const oid=n=>n.toString(16).padStart(40,'0');
    pulls.length=0;
    // Keep old PRs outside the recent window. One failed rerun is much
    // newer than its own PR update. Number and update orders disagree.
    const numbers=[21,...Array.from({length:extraPulls},(_,i)=>1000+i),138,116,108,41,42,6,7,8];
    for (const number of numbers) {
      const head=oid(number*2),merged=oid(number*2+1);
      const pr={...pull,id:'Pull'+number,number,title:'Change '+number,headRefOid:head,mergeCommit:{oid:merged},
        body:'Refs #2',updatedAt:number===1001?'2030-04-01T12:00:00Z':at};
      if (number===116) Object.assign(pr,{body:'Refs #2 · Refs #108',pullState:'CLOSED',mergedAt:null,mergeCommit:null});
      if (number===108) pr.body='Refs #801';
      if (number===41) pr.body='> Refs #801 · Refs #2';
      if (number===42) pr.body='`Refs #801 · Refs #2 · Refs #37`';
      if (number===7) Object.assign(pr,{pullState:'OPEN',mergedAt:null,mergeCommit:null});
      const bad=[41,42,7].includes(number);
      const first=suite(number*4,'pull_request',bad?'FAILURE':'SUCCESS');
      if (number===7) first.workflowRun.updatedAt='2030-03-01T13:00:00Z';
      checks.set(head,commit(head,number===6||number>=1000&&number<1000+emptyHeads?[]:number===138?[first,suite(number*4+1,'pull_request')]:[first]));
      checks.set(merged,commit(merged,[suite(number*4+2,'push'),suite(number*4+3,'push')]));
      pulls.push(pr);
    }
  }
  const items=new Map();
  if (members===0) root.projectItems.nodes=[];
  else {
    items.set(item.id,item);
    for (const row of issues.filter(r=>![2,10,33].includes(r.number)).slice(0,members-1)) {
      const id='ITEM'+row.number;
      row.projectItems={pageInfo,nodes:[{id,project}]};
      items.set(id,{...item,id,content:row});
    }
  }
  const records=new Map([...issues,...children,...pulls].map(row=>[row.id,row]));
  return async input=>{
    calls++;
    const {query='',variables={}}=input;
    let data = structuredClone(base);
    if (query.includes('records:')) {
      data.records={id:'REPO',issues:page(issues),recentClosed:page(children),
        root:{id:root.id,number:2,subIssues:page(children)},pullRequests:page(pulls)};
      data.catalog={projectV2:{id:project.id,fields:{nodes:defs,pageInfo}}};
    } else if (query.includes('more:')) {
      const field=query.includes('pullRequests(')?'pullRequests':'issues';
      const size=Number(query.match(/first:(\d+),after/)[1]);
      data.more={id:'REPO',[field]:page(field==='issues'?issues:pulls,Number(variables.after),size)};
    } else if (query.includes('fieldValueByName')) {
      data.items=variables.items.map(k=>items.get(k));
      if (variables.ids) data.nodes=variables.ids.map(k=>records.get(k));
    } else if (query.includes('commits:')) {
      if (history) data.commits={id:'REPO',...Object.fromEntries(Object.values(variables).map((sha,i)=>['c'+i,checks.get(sha)]))};
      else data.commits={id:'REPO',c0:commit(head,[suite(1,'pull_request')]),
        c1:commit(merge,[suite(2,'push'),suite(3,'push'),suite(4,'schedule','CANCELLED'),suite(5,'issue_comment','SKIPPED')])};
    } else if (query.includes('nodes(ids:')) {
      data.nodes=variables.ids.map(k=>records.get(k));
    } else if (history && input.sha) return {total_count:0,workflow_runs:[]};
    else if (input.sha) throw Error('REST unavailable for synthetic scope');
    else throw Error('Unexpected operation');
    const response=structuredClone({data});
    edit(response,calls,input);
    return response;
  };
}

test('explicit history filters locators before details, batches exact commits and keeps direct references distinct',async()=>{
  const calls=[];
  const source=provider((_r,_n,request)=>calls.push(request),true);
  let baseline;
  const raw=await readGithub(source,signal,[],snapshot=>{baseline=snapshot;},true);
  const result=mapGithub(raw,1,at);
  assert.equal(result.status,'ok');
  const r=result.repository;
  assert.equal(mapGithub(baseline,1,at).repository.pending,true);
  assert.ok(baseline.missingRuns.length>400);
  assert.deepEqual(r.coverage,{history:true,issuesTotal:111,excludedIssues:[10,33],excludedPulls:[21]});
  assert.equal(r.pulls.length,211);
  assert.equal(r.issues.length,109);
  assert.deepEqual(r.issues[0].children.map(c=>[c.number,c.relation]),
    [[4,'historical'],[37,'current'],[152,'current'],[156,'current'],[801,'native']]);
  assert.equal(r.issues.at(-1).reason,'NOT_PLANNED');
  assert.deepEqual(r.pulls.find(p=>p.number===116).refs,[2,108]);
  assert.ok(!r.issues.some(i=>i.number===108));
  assert.ok(r.pulls.filter(p=>[41,42].includes(p.number)).every(p=>!p.refs.length));
  assert.ok(!r.runs.some(run=>run.sha===r.pulls.find(p=>p.number===6).head));
  assert.deepEqual(r.missingRuns,[]);
  const suites=calls.filter(c=>c.query.includes(' commits:'));
  assert.equal(suites.length,9);
  assert.ok(suites.every(c=>Object.keys(c.variables).length<=48));
  assert.equal(calls.filter(c=>c.query.includes('more:')).length,3);
  for (const call of calls) {
    if (call.query.includes('records:') || call.query.includes('more:'))
      assert.doesNotMatch(call.query,/title|body|projectItems|headRefOid/);
    assert.ok(!call.variables.ids?.some(id=>['I0010','I0033','Pull21'].includes(id)));
  }
  for (const mutate of [
    r=>{r.pulls[0].number=21;},
    r=>{r.issues[1].number=10;},
    r=>{r.coverage.history=false;},
    r=>{r.pulls.pop();},
    r=>{r.issues.pop();}
  ]) {
    const invalid=structuredClone(raw);
    mutate(invalid);
    assert.equal(mapGithub(invalid,1,at).status,'invalid');
  }
});

// Synthesized source shape and operation costs. Advance elapsed time without
// any network or wall-clock wait, including a long final verification phase.
const ordinaryWindow={extraIssues:36,extraPulls:104,emptyHeads:8,members:42};
for (const mode of ['ordinary','transient','unresolved','slower','large']) {
  test('bounded history verification and check recovery: '+mode,async t=>{
    let elapsed=0;
    t.mock.method(performance,'now',()=>elapsed);
    const counts={directory:0,details:0,verification:0,suites:0,rest:0};
    const cost={directory:4026,details:3601,verification:4260,suites:4797,rest:3049};
    const large=mode==='large';
    const read=provider(undefined,true,large?{extraIssues:190,extraPulls:231,members:196}:ordinaryWindow);
    const broken=[];
    let baseline,closing=0;
    const wire=await readGithub(async (input,lifetime)=>{
      const {query='',variables={}}=input;
      const op=input.sha?'rest':query.includes(' commits:')?'suites':query.includes('pullState:')?'details':
        query.includes('records:')||query.includes('more:')?'directory':'verification';
      counts[op]++;
      elapsed+=cost[op]*(mode==='slower'?1.25:1);
      if (op==='verification') {
        assert.equal(lifetime,signal);
        if (baseline) closing++;
        assert.ok((variables.ids?.length??0)<=100 && (variables.items?.length??0)<=50);
      }
      if (op==='details') {
        assert.ok(variables.ids.length<=80);
        assert.ok(variables.ids.filter(id=>id.startsWith('Pull')).length<=32);
      }
      if (op==='suites') {
        if (counts.suites===2 && ['transient','unresolved'].includes(mode)) {
          broken.push(...Object.values(variables));
          throw Error('batch transport error');
        }
        if (broken.includes(variables.s0) && mode==='unresolved') throw Error('still offline');
      }
      return read(input);
    },signal,[],value=>{baseline=value;},true);
    assert.ok(baseline.pending && !wire.pending && elapsed<150000);
    assert.equal(mapGithub(wire,1,at).status,'ok');
    assert.equal(closing,large?5:2);
    if (large) {
      assert.equal(wire.issues.length,196);
      assert.equal(wire.pulls.length,239);
      assert.ok(wire.runs.length>0 && wire.missingRuns.length>0);
      assert.ok(wire.missingRuns.length<baseline.missingRuns.length);
      assert.equal(counts.verification,10);
    } else {
      assert.equal(wire.issues.length,42);
      assert.equal(wire.pulls.length,112);
      assert.deepEqual(counts,{directory:2,details:4,verification:4,suites:broken.length?6:5,rest:9});
      assert.deepEqual(wire.missingRuns,mode==='unresolved'?broken:[]);
      if (mode==='unresolved') assert.ok(wire.runs.every(run=>!broken.includes(run.sha)));
    }
  });
}

test('both verification passes check each side, with no empty Project or public-node operation',async()=>{
  for (const members of [0,109]) {
    const verified=[];
    const read=provider((_response,_n,{query,variables})=>{
      if (!query.includes('nodes(ids:') || query.includes('pullState:')) return;
      assert.equal(query.includes('fieldValueByName'),!!variables.items?.length);
      assert.equal(query.includes('nodes(ids:$ids)'),!!variables.ids?.length);
      verified.push(variables);
    },true,{extraPulls:0,members});
    const wire=await readGithub(read,signal,[],undefined,true);
    const n=verified.length/2;
    assert.deepEqual(verified.slice(0,n),verified.slice(n));
    assert.equal(n,members?3:2);
    assert.equal(verified.slice(0,n).flatMap(v=>v.items??[]).length,members);
    assert.equal(verified.slice(0,n).flatMap(v=>v.ids??[]).length,wire.issues.length+wire.pulls.length);
    assert.equal(wire.issues.filter(row=>row.project).length,members);
  }
});

test('an error in one suite cannot certify its SHA or hide unaffected peers',async()=>{
  const rest=[];
  const read=provider(response=>{
    if (response.data.commits) response.errors=[{path:['commits','c0','checkSuites','nodes',0,'workflowRun']}];
  });
  const wire=await readGithub(async input=>{
    if (!input.sha) return read(input);
    rest.push(input.sha);
    throw Error('limited');
  },signal);
  assert.deepEqual(rest,[head]);
  assert.deepEqual(wire.missingRuns,[head]);
  assert.ok(wire.runs.length && wire.runs.every(run=>run.sha===merge));
});

// Drive the real broker through synthetic child stdout and close events. The
// fixed executable, isolated environment and operation whitelist stay intact.
function mockGithubProcess(t) {
  let respond;
  const errors=[];
  t.after(()=>{
    t.mock.restoreAll();
    syncBuiltinESMExports();
    assert.deepEqual(errors,[]);
  });
  t.mock.property(process,'platform','win32');
  t.mock.property(process,'env',{SystemRoot:'X:/isolated',APPDATA:'test',USERPROFILE:'test',LOCALAPPDATA:'test',
    GH_TOKEN:'never-forward'});
  t.mock.method(files.default,'realpath',async path=>path);
  const fake=t.mock.method(processes.default,'spawn',(binary,args,options)=>{
    const child=new EventEmitter();
    child.stdin=new EventEmitter();
    child.stdout=new EventEmitter();
    child.kill=()=>{};
    child.stdin.end=text=>{
      Promise.resolve().then(async()=>{
        assert.equal(binary,'C:\\Program Files\\GitHub CLI\\gh.exe');
        assert.equal(options.shell,false);
        assert.equal(options.windowsHide,true);
        assert.equal(options.env.GH_TOKEN,undefined);
        assert.equal(options.stdio[2],'ignore');
        const input=text ? JSON.parse(text) : {sha:args.at(-1).match(/head_sha=([0-9a-f]{40})/)[1],page:1};
        const {code,reply,bytes,termination}=await respond(input);
        if (bytes) child.stdout.emit('data',bytes);
        else if (reply) child.stdout.emit('data',Buffer.from(JSON.stringify(reply)));
        child.emit('close',code,termination);
      }).catch(error=>{errors.push(error);child.emit('error',error);});
    };
    return child;
  });
  syncBuiltinESMExports();
  // Refuse to enter the broker if the native spawn binding was not replaced.
  assert.equal(processes.spawn,fake);
  return (handler,lifetime=signal)=>{
    respond=handler;
    return readCurrentProject(lifetime,[],undefined,true);
  };
}

test('gh GraphQL exits 0 and 1 isolate the same single alias through SQLite and a bound turn',async t=>{
  const {runtime,read,run,snapshot}=await setup(t);
  const launch=mockGithubProcess(t);
  const source=provider(undefined,true,{...ordinaryWindow,emptyHeads:0});
  let broken,turn;
  for (const code of [0,1]) {
    let suites=0,exact=0;
    const wire=await launch(async input=>{
      const reply=await source(input);
      if (reply.data?.commits && ++suites===1) {
        broken=input.variables.s0;
        reply.errors=[{path:['commits','c0','checkSuites','nodes',0],message:'unavailable'}];
        return {code,reply};
      }
      // A nonzero REST exit cannot certify an empty list, either.
      if (input.sha && input.sha===broken) {exact++;return {code:1,reply};}
      return {code:0,reply};
    });
    assert.equal(suites,5);
    assert.equal(exact,1);
    assert.deepEqual(wire.missingRuns,[broken]);
    read(async()=>wire);
    if (code===0) {
      assert.equal(await run('authorize'),'updated');
      const link=runtime.openSession(session);
      link.mutate({target,revision:0,version:1,action:'focus',requestId:'broker'});
      turn=link.begin(1,1,1,at);
    } else assert.equal(await run('refresh'),'unchanged');
    assert.deepEqual(snapshot().repository.missingRuns,[broken]);
    assert.match(turn.context(1000).repository.pullRequests[0],/未知.*2\/2 成功/);
    assert.match(turn.context(1001).repository.pullRequests[0],/1\/1 成功.*2\/2 成功/);
  }
});

test('gh never retries away an observed scope contradiction or accepts an invalid process reply',async t=>{
  const launch=mockGithubProcess(t);
  const source=provider();
  for (const mode of ['viewer','project','mixed','no-data','no-errors','empty-errors','malformed','encoding',
    'oversize','terminated','exit','aborted']) {
    const lifetime=new AbortController();
    let suites=0;
    await assert.rejects(launch(async input=>{
      const reply=await source(input);
      if (!reply.data.commits) return {code:0,reply};
      suites++;
      const local={path:['commits','c0','checkSuites']};
      const denied={path:['user','projectV2']};
      if (mode==='viewer') { reply.data.viewer.id='OTHER';reply.errors=[local]; }
      if (mode==='project') reply.errors=[denied];
      if (mode==='mixed') reply.errors=[local,denied];
      if (mode==='no-data') return {code:1,reply:{errors:[denied]}};
      if (mode==='empty-errors') reply.errors=[];
      if (mode==='malformed') return {code:1,bytes:Buffer.from('{')};
      if (mode==='encoding') return {code:1,bytes:Buffer.from([255])};
      if (mode==='oversize') return {code:1,bytes:Buffer.alloc(3*1024*1024+1)};
      if (mode==='terminated') return {code:null,termination:'SIGTERM',reply};
      if (mode==='exit') return {code:4,reply};
      if (mode==='aborted') {lifetime.abort();return {code:0,reply};}
      return {code:1,reply};
    },lifetime.signal),/^Error: unavailable$/);
    assert.equal(suites,1,mode);
  }
});

test('gh transport with no response body can only recover by verifying a fresh batch once',async t=>{
  const launch=mockGithubProcess(t);
  const source=provider();
  for (const transient of [true,false]) {
    let suites=0;
    const wire=await launch(async input=>{
      if (input.query?.includes(' commits:') && (++suites===1 || !transient)) return {code:1};
      return {code:0,reply:await source(input)};
    });
    assert.equal(suites,2);
    assert.deepEqual(wire.missingRuns,transient?[]:[head,merge]);
    assert.equal(wire.runs.length,transient?5:0);
  }
});

test('batch retries and exact pages share a hard recovery budget',async()=>{
  let suites=0,rest=0;
  const read=provider(undefined,true,{...ordinaryWindow,emptyHeads:100});
  const wire=await readGithub(async input=>{
    if (input.sha) rest++;
    if (input.query?.includes(' commits:') && ++suites<=2) throw Error('transient');
    return read(input);
  },signal,[],undefined,true);
  assert.equal(suites,7);
  assert.equal(rest,22);
  assert.equal(wire.missingRuns.length,101-rest);
});

test('a retry must still respect identity, withdrawal and the closing verification',async()=>{
  for (const mode of ['withdraw','identity','changed','field','cancel-checks']) {
    const controller=new AbortController();
    let suites=0,closing=0,partial=false;
    const read=provider(({data})=>{
      if (data.commits && mode==='identity') data.viewer.id='CHANGED';
      if (partial && data.items) {
        closing++;
        if (mode==='changed') data.nodes[0].updatedAt='2031-01-01T00:00:00Z';
        if (mode==='field') data.items[0].project.id='OTHER';
      }
    });
    const pending=readGithub(async (input,operation)=>{
      if (input.query?.includes(' commits:')) {
        if (++suites===1) throw Error('first request failed');
        if (mode==='withdraw') {
          controller.abort();
          assert.equal(operation.aborted,true);
        }
        if (mode==='cancel-checks') throw Error('retry failed');
      }
      return read(input);
    },controller.signal,[],()=>{partial=true;});
    if (mode==='cancel-checks') {
      const wire=await pending;
      assert.deepEqual(wire.missingRuns,[head,merge]);
      assert.equal(wire.runs.length,0);
    } else await assert.rejects(pending);
    assert.equal(suites,2);
    assert.equal(closing,['withdraw','identity'].includes(mode)?0:1);
  }
});

test('history rejects page drift, identity replacement and cancellation during a later suite batch',async()=>{
  for (const mutate of [
    page=>{page.nodes.pop();}, page=>{page.pageInfo.hasNextPage=false;},page=>{page.totalCount--;},
    page=>{page.nodes[1]=page.nodes[0];}, page=>{page.nodes[1].id='ROOT';},
    page=>{page.pageInfo.endCursor='100';}
  ]) await assert.rejects(readGithub(provider(({data})=>{
    if (data.more?.pullRequests?.pageInfo.hasNextPage) mutate(data.more.pullRequests);
  },true),signal,[],undefined,true));
  let count=0;
  await assert.rejects(readGithub(provider(({data})=>{
    if (data.commits && ++count===3) data.viewer.id='ANOTHER';
  },true),signal,[],undefined,true));
  assert.equal(count,3);
  const stopped=new AbortController();
  count=0;
  await assert.rejects(readGithub(provider(({data})=>{
    if (data.commits && ++count===2) stopped.abort();
  },true),stopped.signal,[],undefined,true));
  assert.equal(count,2);
});

test('long titles remain bindable, numbered PR queries stay on the selected issue and checks fit a 2 KiB turn',async t=>{
  const {runtime,run,read,snapshot}=await setup(t);
  const raw=await readGithub(provider(undefined,true),signal,[],undefined,true);
  let reads=0;
  read(async()=>{reads++;return raw;});
  assert.equal(await run('authorize'),'updated');
  const binding=runtime.openSession(session);
  assert.equal(binding.mutate({target,revision:0,version:1,action:'focus',requestId:'history'}).revision,1);
  const turn=binding.begin(1,1,1,at);
  const ordinary=turn.context();
  assert.ok(ordinary.target.title.endsWith('…'));
  assert.equal(ordinary.repository.pullRequests.length,3);
  assert.match(ordinary.repository.pullRequests[0],/^PR #1001 /);
  assert.ok(ordinary.repository.pullRequests.some(row=>/^PR #7 .*失败/.test(row)));
  const exact=turn.context(138);
  assert.equal(exact.repository.pullRequests.length,1);
  const pr=snapshot().repository.pulls.find(p=>p.number===138);
  const line=exact.repository.pullRequests[0];
  assert.match(line,/PR #138 MERGED · Refs #2/);
  assert.ok(line.includes(pr.head+' 2/2 成功') && line.includes(pr.merge+' 2/2 成功'));
  assert.match(turn.context(116).repository.pullRequests[0],/CLOSED.*未合入.*无合入提交/);
  assert.match(turn.context(6).repository.pullRequests[0],/未观测.*2\/2 成功/);
  for (const n of [41,42,108,21,9999]) {
    assert.deepEqual(turn.context(n).repository.pullRequests,[]);
    assert.match(turn.context(n).repository.scope,/未核实到/);
  }
  for (const facts of [ordinary,exact,turn.context(116),turn.context(41)]) {
    assert.ok(Buffer.byteLength(JSON.stringify(facts))<=2048);
    assert.doesNotMatch(JSON.stringify(facts),/private-example|FIELD|OPTION|Project|ITEM/);
  }
  const other='gh:1485374853:I2102';
  const issue=runtime.query(runtime.subject,{kind:'requirement',requirementId:other});
  assert.equal(issue.publicSummary.repository.reason,'NOT_PLANNED');
  assert.equal(reads,1);
  raw.runs=raw.runs.filter(r=>r.sha!==pr.head);
  raw.missingRuns.push(pr.head);
  assert.equal(await run('refresh'),'updated');
  assert.match(turn.context().repository.pullRequests.join(' '),/PR #138 .*未知/);
  assert.match(turn.context(138).repository.pullRequests[0],/未知.*2\/2 成功/);
  assert.equal(turn.read(exact.version,138),false);
  assert.equal(await run('revoke'),'revoked');
  assert.equal(turn.context(138),undefined);
});

test('only a contiguous first-line prefix of explicit Refs declarations qualifies for a bound turn',async()=>{
  const cases=[
    ['Refs #801 · Refs #2\r\nRefs #37',[801,2]],
    ['   refs #801, Refs #2; REFS #37 · [说明](url) · Refs #4',[801,2,37]],
    ['Refs #801, #2. 后续说明 · Refs #37',[801]],
    ['Refs #801 · · Refs #2',[801]],
    ['Refs #801 · Refs #2other ; Refs #37',[801]],
    ['Refs #801 · Refs #2.1 · Refs #37',[801]],
    ['Refs #801 · Refs #0002 · Refs #37',[801]],
    ['Refs #801 · Refs #1234567890 · Refs #37',[801]],
    ['Refs #801 · <!-- ignored · Refs #2 · -->',[801]],
    ['\nRefs #2',[]],['· Refs #2',[]],['Refs another/repo#801 · Refs #2',[]],
    ['> Refs #801 · Refs #2',[]],['> 引文 · Refs #2 · 说明',[]],
    ['`Refs #801 · Refs #2 · Refs #37`',[]],
    ['    Refs #801 · Refs #2',[]],['  \tRefs #801, Refs #2',[]],['\tRefs #2',[]],
    ['<!-- Refs #801 · Refs #2 · -->',[]]
  ];
  for (const [body,expected] of cases) {
    const raw=await readGithub(provider(({data})=>{
      const row=data.nodes?.find(node=>node.id==='PULL');
      if (row) row.body=body;
    }),signal);
    assert.deepEqual(raw.pulls[0].refs,expected,body);
  }
});

test('native Issue identity, historical edge, field IDs and exact workflow trigger remain distinct',async()=>{
  let baseline;
  const wire=await readGithub(provider(),signal,[],item=>{ baseline=item; });
  assert.equal(baseline.pending,true);
  assert.equal(baseline.runs.length,0);
  const {repository:r}=mapGithub(wire,2,at);
  assert.equal(r.issues[0].state,'OPEN');
  assert.deepEqual(r.issues[0].children.map(c=>c.relation),['historical','current','native']);
  assert.equal(r.issues[0].project.fields['Planned End'].value,null);
  assert.equal(r.issues[0].project.fields.Execution.option,'OPTION5');
  assert.deepEqual(r.pulls[0].refs,[2,801]);
  assert.equal(r.runs.filter(run=>run.sha===merge && run.event==='push').length,2);
  assert.equal(r.runs.filter(run=>run.sha===head && run.event==='pull_request').length,1);
  assert.deepEqual(r.runs.slice(-2).map(run=>run.conclusion),['cancelled','skipped']);
  assert.equal(r.changes.length,0);
  assert.ok(!JSON.stringify(r).includes('Do not interpret'));
  const draft=await readGithub(provider(({data})=>{
    const pr=data.nodes?.find(r=>r.id==='PULL');
    if (pr) Object.assign(pr,{pullState:'OPEN',mergedAt:null,isDraft:true});
  }),signal);
  assert.equal(draft.pulls[0].merge,null);
  assert.equal(draft.pulls[0].draft,true);
});

test('partial GraphQL, pagination gaps, ambiguous identity, wrong Project or field and moved content fail closed',async()=>{
  for (const mutate of [
    r=>{r.errors=[{message:'not for output'}];},
    r=>{r.data.viewer.id='OTHER';},
    r=>{r.data.repository.databaseId=1;},
    r=>{r.data.records.root.subIssues.pageInfo.hasNextPage=true;},
    r=>{r.data.records.issues.totalCount=2;},
    r=>{r.data.records.issues.nodes[0].number=10;},
    r=>{r.data.catalog.projectV2.fields.nodes.push(r.data.catalog.projectV2.fields.nodes[0]);}
  ]) await assert.rejects(readGithub(provider((r,n)=>{if(n===1)mutate(r);}),signal));
  for (const edit of [
    row=>{row.projectItems.nodes.push({id:'WXYZ',project:{id:'PROJECT'}});},
    row=>{row.repository.id='OTHER';},
    row=>{row.number=10;},
    row=>{row.__typename='PullRequest';}
  ]) await assert.rejects(readGithub(provider((r,n)=>{if(n===2)edit(r.data.nodes[0]);}),signal));
  for (const mutate of [
    item=>{item.project.id='OTHER';},
    item=>{item.content.repository.id='OTHER';},
    item=>{item.content.__typename='PullRequest';},
    item=>{item.content.updatedAt='2031-02-01T00:00:00Z';},
    item=>{delete item.f0;},
    item=>{item.f4.field.id='FIELD7';},
    item=>{item.f1=item.f4;}
  ]) await assert.rejects(readGithub(provider((r,n)=>{if(n===3)mutate(r.data.items[0]);}),signal));
  await assert.rejects(readGithub(provider(),signal,['MISSING']));
  for (const changeDuring of [2,3,4,5]) {
    await assert.rejects(readGithub(provider((r,n)=>{if(n===changeDuring) r.data.viewer.id='NEW-VIEWER';}),signal));
  }
});

test('a missing or inconsistent suite can only withhold its SHA. A partial REST page never produces success',async()=>{
  for(const edit of [
    suite=>{suite.workflowRun.resourcePath='/elsewhere/actions/runs/123';},
    suite=>{suite.repository.databaseId=1;},
    suite=>{suite.status='IN_PROGRESS';},
    suite=>{suite.workflowRun=null;}
  ]) {
    const read=provider(({data})=>{ if (data.commits) edit(data.commits.c1.checkSuites.nodes[0]); });
    const wire=await readGithub(async (req,signal)=>req.sha ? {total_count:2,workflow_runs:[
      {repository:{id:1485374853},head_sha:req.sha,id:77,conclusion:'success'}]} : read(req,signal),signal);
    const r=mapGithub(wire,2,at).repository;
    assert.deepEqual(r.missingRuns,[merge]);
    assert.equal(r.runs.length,1);
    assert.equal(r.runs[0].sha,head);
  }
});

test('running suites use an exact REST operation, retries honor cancellation and the selected scope',async()=>{
  const fallback = provider(({data})=>{
    if (data.commits) data.commits.c0.checkSuites.nodes[0].status='IN_PROGRESS';
  });
  const requested=[];
  const wire=await readGithub(async (input,signal)=>{
    if (!input.sha) return fallback(input,signal);
    requested.push(input);
    return {total_count:1,workflow_runs:[{repository:{id:repository.databaseId},head_sha:head,id:50000000001,
      workflow_id:41,run_attempt:2,name:'In progress',event:'pull_request',status:'in_progress',
      conclusion:null,updated_at:at}]};
  },signal);
  assert.deepEqual(requested,[{sha:head,page:1}]);
  const r=mapGithub(wire,2,at).repository;
  assert.deepEqual(r.missingRuns,[]);
  assert.equal(r.runs[0].source,'run');
  assert.equal(r.runs[0].conclusion,null);
  const cancel=new AbortController();
  cancel.abort();
  await assert.rejects(readGithub(provider(),cancel.signal));
});

const session={namespace:'f'.repeat(64),workspaceId:'team',sessionId:'session',createdAt:10};
const id='gh:1485374853:ROOT';
const target={kind:'requirement',id,requirementId:id};
const workspace={kind:'workspace'};
async function setup(t) {
  const dir=mkdtempSync(join(tmpdir(),'github-unit-'));
  const path=join(dir,'workspace.sqlite');
  let wire=await readGithub(provider(),signal);
  let runtime,reader=async()=>wire;
  const github={namespace:session.namespace,available:()=>true,read:(...args)=>reader(...args)};
  const restart=()=>{
    runtime?.close();
    runtime=create({databasePath:path,github});
    return runtime;
  };
  t.after(()=>{runtime?.close();rmSync(dir,{recursive:true,force:true,maxRetries:4});});
  return {runtime:restart(),restart,path,wire,read:f=>{reader=f;},github,
    run:command=>runtime.github.run(command),snapshot:()=>runtime.query(runtime.subject,workspace).snapshot};
}

test('authorization, observed schedule delta, restart, native receipt and epoch boundaries use one durable workspace',async t=>{
  const {runtime,wire,run,snapshot,restart,path,github}=await setup(t);
  assert.throws(()=>create({databasePath:path,github,r101Stream:'synthetic'}));
  assert.equal(runtime.grant('A').status,'invalid');
  assert.equal(snapshot(),undefined);
  assert.equal(await run('refresh'),'locked');
  assert.equal(await run('authorize'),'updated');
  assert.equal(await run('refresh'),'unchanged');
  assert.equal(runtime.query('A',workspace).status,'unavailable');
  assert.equal(runtime.query(runtime.subject,{kind:'workspace',version:1}).status,'unavailable');
  assert.equal((await runtime.ingest({})).status,'unavailable');
  assert.deepEqual(snapshot().requirements,[]);
  const old=runtime.openView(runtime.subject);
  const notices=[];
  old.observe(workspace,{onEvent:event=>notices.push(event.type)});
  assert.equal(runtime.openSession({...session,namespace:'wrong'}),undefined);
  const binding=runtime.openSession(session);
  assert.equal(binding.page({...target,id:'R-101'}),undefined);
  assert.equal(binding.mutate({target,revision:0,version:1,action:'focus',requestId:'select'}).revision,1);
  const turn=binding.begin(1,1,1,at);
  const facts=turn.context();
  assert.equal(facts.state,'OPEN');
  assert.deepEqual(runtime.query(runtime.subject,{kind:'requirement',requirementId:id}).publicSummary,facts);
  assert.equal(runtime.query(runtime.subject,{kind:'requirement',requirementId:'R-101'}).reason,'not-found');
  assert.equal(facts.currentPlan,undefined);
  assert.equal(facts.repository.children.includes(4),false);
  assert.doesNotMatch(JSON.stringify(facts),/private-example|FIELD|OPTION/);
  assert.ok(facts.repository.pullRequests[0].includes('2/2 成功'));
  const end=wire.issues[0].project.fields['Planned End'];
  end.value='2030-01-11';
  assert.equal(await run('refresh'),'updated');
  assert.deepEqual(snapshot().repository.changes,[]);
  assert.equal(turn.read(facts.version),false);
  end.value='2030-01-12';
  assert.equal(await run('refresh'),'updated');
  assert.deepEqual(snapshot().repository.changes.map(c=>[c.field,c.prior,c.next]),[['Planned End','2030-01-11','2030-01-12']]);
  assert.deepEqual(notices,['snapshot','invalidate','snapshot','invalidate','snapshot']);
  const observed = snapshot();
  const other = {...wire.issues.find(i=>i.number===801),id:'C149',number:149};
  wire.issues.push(other);
  wire.coverage.issuesTotal++;
  const parent = wire.issues[0];
  parent.children.push({id:other.id,number:other.number});
  // An independently observed native edge can change without any bump to
  // the Issue updatedAt. Keep the evidence for earlier schedule changes.

  assert.equal(await run('refresh'),'updated');
  assert.equal(snapshot().version,observed.version+1);
  assert.equal(snapshot().repository.issues[0].children.find(c=>c.number===149).relation,'current');
  assert.equal(snapshot().repository.changes.length,1);
  const version=snapshot().version;
  const next=restart();
  assert.equal(snapshot(),undefined);
  assert.equal(await run('authorize'),'unchanged');
  assert.equal(version,snapshot().version);
  assert.equal(next.openSession(session).page().links[0].primary,true);
  assert.equal(await run('revoke'),'revoked');
  assert.equal(snapshot(),undefined);
  assert.equal(await run('authorize'),'updated');
  assert.deepEqual(snapshot().repository.changes,[]);
  assert.deepEqual(next.openSession(session).page().links,[]);
  assert.equal(old.query(workspace).status,'unavailable');
});

test('an exact PR selector has its own native delivery cursor and does not infer a change from activity rows', async t => {
  const { runtime, run } = await setup(t);
  assert.equal(await run('authorize'), 'updated');
  const binding = runtime.openSession(session);
  assert.equal(binding.mutate({ target, revision: 0, version: 1, action: 'focus', requestId: 'exact-cursor' }).revision, 1);
  const first = binding.begin(1, 1, 1, at);
  const original = first.context(808);
  assert.equal(original.changeState, 'initial');
  assert.equal(first.read(original.version, 808), true);
  assert.equal(first.end('completed'), true);
  const second = binding.begin(2, 2, 1, at);
  const repeated = second.context(808);
  assert.equal(repeated.changeState, 'none');
  assert.deepEqual(repeated.changes, []);
  assert.equal(second.read(repeated.version, 808), true);
  assert.equal(second.end('completed'), true);
  const ordinary = binding.begin(3, 3, 1, at).context();
  assert.equal(ordinary.changeState, 'initial');
});

test('native PR comparisons isolate public evidence, attempts, missing coverage and unrelated updates',async t=>{
  const {runtime,wire,run}=await setup(t);
  assert.equal(await run('authorize'),'updated');
  const binding=runtime.openSession(session);
  binding.mutate({target,revision:0,version:1,action:'focus',requestId:'compare'});
  let turn=0;
  const read=(number,expected)=>{
    const active=binding.begin(++turn,turn,1,at);
    const facts=active.context(number);
    assert.equal(facts.changeState,expected);
    assert.ok(Buffer.byteLength(JSON.stringify(facts))<=2048);
    assert.doesNotMatch(JSON.stringify(facts),/private-example|FIELD|OPTION|Project|ITEM/);
    assert.ok(active.read(facts.version,number));
    assert.ok(active.end('completed'));
    return facts;
  };
  read(808,'initial');
  read(undefined,'initial');
  read(999,'unknown');
  read(999,'unknown');
  const other={...wire.pulls[0],number:809,id:'OTHER-PULL',refs:[801]};
  wire.pulls.push(other);
  wire.pullsTotal++;
  assert.equal(await run('refresh'),'updated');
  read(808,'none');
  read(undefined,'none');
  wire.issues[0].title='Renamed issue';
  assert.equal(await run('refresh'),'updated');
  assert.deepEqual(read(undefined,'new').changedFields,['事项标题']);
  assert.deepEqual(read(808,'new').changedFields,['事项标题']);
  wire.runs.find(r=>r.sha===head && r.event==='pull_request').attempt++;
  assert.equal(await run('refresh'),'updated');
  assert.deepEqual(read(808,'new').changedFields,['头提交检查']);
  read(808,'none');
  wire.runs=wire.runs.filter(r=>r.sha!==merge);
  wire.missingRuns=[merge];
  assert.equal(await run('refresh'),'updated');
  read(808,'unknown');
  read(808,'unknown');
  wire.pulls[0].refs=[801];
  assert.equal(await run('refresh'),'updated');
  assert.deepEqual(read(808,'unknown').repository.pullRequests,[]);
});

const t0 = Date.parse('2030-01-01T08:00:00Z');
async function timed(t) {
  t.mock.timers.enable({apis:['Date','setTimeout'],now:t0});
  const env=await setup(t);
  const end=env.wire.issues[0].project.fields['Planned End'];
  end.value='2030-01-10';
  assert.equal(await env.run('authorize'),'updated');
  const edge=env.runtime.openSession(session);
  assert.equal(edge.mutate({target,revision:0,version:1,action:'focus',requestId:'original'}).revision,1);
  const turn=edge.begin(1,1,1,at);
  assert.equal(turn.context().state,'OPEN');
  return {...env,edge,turn,end,epoch:env.runtime.meta().epoch,move:seconds=>t.mock.timers.setTime(t0+seconds*1000)};
}

test('a pre-history light snapshot stays hidden on restart, then upgrades without changing the primary issue',async t=>{
  const {runtime,path,run,restart,snapshot,epoch}=await timed(t);
  runtime.close();
  const db=new DatabaseSync(path);
  try {
    db.exec("UPDATE nextgen_snapshot_version SET snapshot_json=json_remove(snapshot_json,'$.repository.coverage')");
  } finally {db.close();}
  const next=restart();
  assert.equal(snapshot(),undefined);
  assert.equal(await run('authorize'),'updated');
  assert.equal(next.meta().epoch,epoch);
  assert.equal(snapshot().repository.coverage.history,false);
  assert.equal(snapshot().version,2);
  const binding=next.openSession(session);
  assert.equal(binding.page().links.find(link=>link.primary).id,id);
  assert.equal(binding.begin(2,2,1,at).context(808).repository.pullRequests.length,1);
  assert.equal(await run('refresh'),'unchanged');
});

test('a refresh never reuses an old success for a missing SHA, including a failed follow-up',async t=>{
  const {runtime,wire,run,read,snapshot}=await setup(t);
  assert.equal(await run('authorize'),'updated');
  const binding=runtime.openSession(session);
  binding.mutate({target,revision:0,version:1,action:'focus',requestId:'checks'});
  const turn=binding.begin(1,1,1,at);
  const original=turn.context(808);
  assert.match(original.repository.pullRequests[0],/2\/2 成功/);
  const incomplete={...wire,runs:wire.runs.filter(r=>r.sha!==merge),missingRuns:[merge]};
  read(async(_signal,_tracked,baseline)=>{
    await baseline({...wire,runs:[],pending:true,missingRuns:[head,merge]});
    assert.equal(turn.context(808).version,original.version);
    return incomplete;
  });
  assert.equal(await run('refresh'),'updated');
  assert.equal(snapshot().repository.runs.length,1);
  assert.match(turn.context(808).repository.pullRequests[0],/1\/1 成功.*未知/);
  assert.equal(turn.read(original.version,808),false);
  read(async()=>{throw Error();});
  assert.equal(await run('refresh'),'unavailable');
  assert.equal(turn.context(808),undefined);
  assert.equal(snapshot(),undefined);
});

test('an expired clean restart cannot restore old GitHub bindings or infer changes across the gap',async t=>{
  const {runtime,epoch,move,restart,end,snapshot,run}=await timed(t);
  runtime.close();
  move(40*60);
  const next=restart();
  assert.equal(snapshot(),undefined);
  end.value='2030-01-12';
  assert.equal(await run('authorize'),'updated');
  assert.ok(next.meta().epoch>epoch);
  assert.deepEqual(snapshot().repository.changes,[]);
  assert.deepEqual(next.openSession(session).page().links,[]);
});

for (const action of ['authorize','refresh']) {
  test('absolute expiry during '+action+' rejects the late response even without a timer callback',async t=>{
    const {runtime,epoch,move,end,wire,read,snapshot,run,turn,edge}=await timed(t);
    const old=runtime.openView(runtime.subject);
    const notifications=[];
    old.observe(workspace,{onEvent:e=>notifications.push(e.type)});
    let finish,began;
    const started=new Promise(resolve=>{began=resolve;});
    read(async signal=>{began(signal);return new Promise(resolve=>{finish=resolve;});});
    move(590);
    const pending=run(action);
    const signal=await started;
    move(610);
    if (action==='refresh') assert.equal(await run('status'),'locked');
    end.value='2030-01-15';
    finish(wire);
    assert.ok(['stopped','unavailable','locked'].includes(await pending));
    assert.equal(signal.aborted,true);
    assert.equal(await run('status'),'locked');
    assert.equal(runtime.meta().version,1);
    assert.ok(runtime.meta().epoch>epoch);
    assert.equal(snapshot(),undefined);
    assert.equal(turn.context(),undefined);
    assert.equal(edge.page(),undefined);
    assert.deepEqual(notifications,['snapshot','closed']);
    read(async()=>wire);
    assert.equal(await run('authorize'),'updated');
    assert.deepEqual(runtime.openSession(session).page().links,[]);
    assert.deepEqual(snapshot().repository.changes,[]);
    assert.equal(old.query(workspace).status,'unavailable');
  });
}

test('a restart near expiry cannot accept re-authorization after the original deadline',async t=>{
  const {runtime,epoch,move,restart,end,wire,read,run,snapshot}=await timed(t);
  runtime.close();
  move(590);
  const next=restart();
  assert.equal(await run('status'),'locked');
  read(async()=>{
    move(610);
    end.value='2030-01-17';
    return wire;
  });
  assert.equal(await run('authorize'),'unavailable');
  assert.equal(await run('status'),'locked');
  assert.equal(next.meta().version,1);
  assert.ok(next.meta().epoch>epoch);
  assert.equal(snapshot(),undefined);
  assert.equal(await run('authorize'),'updated');
  assert.deepEqual(next.openSession(session).page().links,[]);
  assert.deepEqual(snapshot().repository.changes,[]);
});

test('unchanged read persists a verification time independent of the snapshot and resets the comparison window',async t=>{
  const {runtime,epoch,move,restart,end,snapshot,run}=await timed(t);
  const frames=[];
  runtime.openView(runtime.subject).observe(workspace,{onEvent:e=>frames.push(e.type)});
  const digest=snapshot().digest;
  move(300);
  assert.equal(await run('refresh'),'unchanged');
  assert.equal(snapshot().version,1);
  assert.equal(snapshot().digest,digest);
  assert.deepEqual(frames,['snapshot']);
  runtime.close();
  move(540);
  const next=restart();
  assert.equal(snapshot(),undefined);
  end.value='2030-01-15';
  assert.equal(await run('authorize'),'updated');
  assert.equal(next.meta().epoch,epoch);
  assert.equal(next.openSession(session).page().links[0].primary,true);
  const [change]=snapshot().repository.changes;
  assert.equal(change.previousObservation,new Date(t0+300000).toISOString());
  assert.equal(change.observation,new Date(t0+540000).toISOString());
});

test('observed clock rollback cannot restore an old handle or a prior comparison window',async t=>{
  const {runtime,epoch,move,run,turn,edge}=await timed(t);
  move(355);
  assert.equal(await run('status'),'current');
  move(350);
  assert.equal(await run('status'),'locked');
  move(360);
  assert.equal(await run('status'),'locked');
  assert.equal(turn.context(),undefined);
  assert.equal(edge.page(),undefined);
  assert.ok(runtime.meta().epoch>epoch);
});

test('authorization on the exact boundary starts a new epoch even without a previous status or timer wake',async t=>{
  const {runtime,epoch,move,run,edge,turn,end,snapshot}=await timed(t);
  end.value='2030-01-11';
  move(600);
  assert.equal(await run('authorize'),'updated');
  assert.ok(runtime.meta().epoch>epoch);
  assert.equal(turn.context(),undefined);
  assert.equal(edge.page(),undefined);
  assert.deepEqual(runtime.openSession(session).page().links,[]);
  assert.deepEqual(snapshot().repository.changes,[]);
});

test('an unchanged check extends continuity past the original expiry, never past its own deadline',async t=>{
  const {runtime,epoch,move,restart,run}=await timed(t);
  move(300);
  assert.equal(await run('refresh'),'unchanged');
  runtime.close();
  move(660);
  const second=restart();
  assert.equal(await run('refresh'),'locked');
  assert.equal(await run('authorize'),'unchanged');
  assert.equal(second.meta().epoch,epoch);
  assert.equal(second.openSession(session).page().links[0].primary,true);
  move(1110);
  second.close();
  move(1260);
  const third=restart();
  assert.equal(await run('authorize'),'updated');
  assert.ok(third.meta().epoch>epoch);
  assert.deepEqual(third.openSession(session).page().links,[]);
});

test('a rollback across a locked restart still invalidates the old verification',async t=>{
  const {runtime,epoch,move,restart,run}=await timed(t);
  runtime.close();
  move(540);
  const locked=restart();
  assert.equal(await run('status'),'locked');
  locked.close();
  move(480);
  const next=restart();
  assert.ok(next.meta().epoch>epoch);
  move(560);
  assert.equal(await run('authorize'),'updated');
  assert.deepEqual(next.openSession(session).page().links,[]);
});

for (const invalid of ['missing','future','malformed','foreign']) {
  test('an invalid durable verification cannot renew a binding: '+invalid,async t=>{
    const {runtime,path,restart,run,epoch}=await timed(t);
    runtime.close();
    const db=new DatabaseSync(path);
    try {
      const key="key='githubVerification'";
      const saved=JSON.parse(db.prepare('SELECT value FROM nextgen_meta WHERE '+key).get().value);
      if (invalid==='missing') db.exec('DELETE FROM nextgen_meta WHERE '+key);
      else {
        if (invalid==='future') saved.seenAt=saved.checkedAt=t0+1000;
        if (invalid==='foreign') saved.generation++;
        db.prepare('UPDATE nextgen_meta SET value=? WHERE '+key).run(invalid==='malformed'?'?':JSON.stringify(saved));
      }
    } finally {db.close();}
    const next=restart();
    assert.ok(next.meta().epoch>epoch);
    assert.equal(await run('authorize'),'updated');
    assert.deepEqual(next.openSession(session).page().links,[]);
  });
}

for (const changed of [false,true]) {
  test('failed verification rolls back the '+(changed?'new revision':'unchanged renewal')+' and fences access',async t=>{
    const {runtime,path,run,move,end,snapshot,epoch,edge}=await timed(t);
    const db=new DatabaseSync(path);
    try {
      db.exec("CREATE TRIGGER deny_check BEFORE UPDATE ON nextgen_meta WHEN NEW.key='githubVerification' BEGIN SELECT RAISE(ABORT,'forced'); END");
      if (changed) end.value='2030-01-15';
      move(300);
      assert.equal(await run('refresh'),'unavailable');
      assert.equal(runtime.meta().version,1);
      assert.ok(runtime.meta().epoch>epoch);
      assert.equal(snapshot(),undefined);
      assert.equal(edge.page(),undefined);
      assert.equal(db.prepare("SELECT value FROM nextgen_meta WHERE key='githubVerification'").get(),undefined);
      assert.equal(db.prepare('SELECT count(*) AS n FROM nextgen_receipt').get().n,1);
    } finally {db.close();}
  });
}

test('early issue availability is independent of CI, late evidence cannot escape withdrawal',async t=>{
  const {runtime,snapshot,run,read,wire}=await setup(t);
  let release,partial;
  const started=new Promise(resolve=>{partial=resolve;});
  read(async (_signal,tracked,baseline)=>{
    assert.deepEqual(tracked,[]);
    await baseline({...wire,runs:[],pending:true,missingRuns:[head,merge]});
    partial();
    return new Promise(resolve=>{release=resolve;});
  });
  const first=run('authorize');
  await started;
  assert.equal(snapshot().repository.pending,true);
  assert.equal(snapshot().repository.issues[0].number,2);
  assert.equal(snapshot().repository.runs.length,0);
  assert.equal(runtime.revoke(runtime.subject).status,'ok');
  release(wire);
  assert.equal(await first,'stopped');
  assert.equal(runtime.meta().version,1);
  assert.equal(snapshot(),undefined);
});

test('revocation outranks a late response, mixed views, lost source identity and failed transaction',async t=>{
  const {runtime,snapshot,run,read,path,wire}=await setup(t);
  let release,started;
  const pending=new Promise(resolve=>{started=resolve;});
  assert.equal(await run('authorize'),'updated');
  const old=runtime.openView(runtime.subject);
  read(async signal=>{started(signal);return new Promise(resolve=>{release=resolve;});});
  const refresh=run('refresh');
  const inFlight=await pending;
  assert.equal(await run('refresh'),'busy');
  assert.equal(await run('revoke'),'revoked');
  assert.equal(inFlight.aborted,true);
  release(wire);
  assert.equal(await refresh,'stopped');
  assert.equal(old.query(workspace).status,'unavailable');
  assert.equal(snapshot(),undefined);
  read(async()=>wire);
  assert.equal(await run('authorize'),'updated');
  const previous=runtime.meta().version;
  const db=new DatabaseSync(path);
  try {
    db.exec("CREATE TRIGGER abort_repository BEFORE INSERT ON nextgen_snapshot_version BEGIN SELECT RAISE(ABORT,'forced'); END");
    wire.issues[0].title='Changed';
    assert.equal(await run('refresh'),'unavailable');
    assert.equal(runtime.meta().version,previous);
    assert.equal(snapshot(),undefined);
    assert.equal(db.prepare('SELECT count(*) AS n FROM nextgen_receipt').get().n,previous);
    db.exec('DROP TRIGGER abort_repository');
  } finally {db.close();}
  assert.equal(await run('authorize'),'updated');
  read(async()=>{throw Error('untrusted');});
  assert.equal(await run('refresh'),'unavailable');
  assert.equal(snapshot(),undefined);
});
