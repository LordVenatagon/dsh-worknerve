// Synthetic responses only. No gh import, account, process or network in CI.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createNextGenWorkspaceRuntime as create } from '@worknerve/dsh-plugin/backend';
import { readGithub } from '../../packages/dsh-plugin/src/backend/github-source.ts';
import { mapGithub } from '../../packages/worknerve/src/domains/adapter/github.ts';

const repository = { id:'REPO', databaseId:1485374853, isPrivate:false, nameWithOwner:'LordVenatagon/dsh-worknerve' };
const at = '2030-01-01T08:00:00Z';
const fields = ['Planned Start','Planned End','Actual Start','Actual End','Status','Execution','Stage','Health'];
const signal = new AbortController().signal;
const head = 'a'.repeat(40), merge = 'b'.repeat(40);
function provider(edit=()=>{}) {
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
  const pull = { __typename:'PullRequest',id:'PULL',number:808,title:'Synthetic change',state:'MERGED',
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
  return async input=>{
    calls++;
    const {query='',variables={}}=input;
    let data = structuredClone(base);
    if (query.includes('records:')) {
      data.records={id:'REPO',issues:{totalCount:1,nodes:[root],pageInfo},recentClosed:{nodes:[],pageInfo},
        root:{...root,subIssues:{totalCount:children.length,nodes:children,pageInfo}},
        pullRequests:{totalCount:1,nodes:[pull]}};
      data.catalog={projectV2:{id:project.id,fields:{nodes:defs,pageInfo}}};
    } else if (query.includes('fieldValueByName')) {
      assert.deepEqual(variables.ids,['ITEM']);
      data.nodes=[item];
    } else if (query.includes('commits:')) {
      data.commits={id:'REPO',c0:commit(head,[suite(1,'pull_request')]),
        c1:commit(merge,[suite(2,'push'),suite(3,'push'),suite(4,'schedule','CANCELLED'),suite(5,'issue_comment','SKIPPED')])};
    } else if (query.includes('nodes(ids:')) {
      data.nodes=variables.ids.map(k=>[root,...children,pull].find(row=>row.id===k));
    } else if (input.sha) throw Error('REST unavailable for synthetic scope');
    else throw Error('Unexpected operation');
    const response=structuredClone({data});
    edit(response,calls,input);
    return response;
  };
}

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
    if (data.records) Object.assign(data.records.pullRequests.nodes[0],{state:'OPEN',mergedAt:null,isDraft:true});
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
    r=>{r.data.records.issues.nodes[0].projectItems.nodes.push({id:'WXYZ',project:{id:'PROJECT'}});},
    r=>{r.data.catalog.projectV2.fields.nodes.push(r.data.catalog.projectV2.fields.nodes[0]);}
  ]) await assert.rejects(readGithub(provider((r,n)=>{if(n===1)mutate(r);}),signal));
  for (const mutate of [
    item=>{item.project.id='OTHER';},
    item=>{item.content.repository.id='OTHER';},
    item=>{item.content.__typename='PullRequest';},
    item=>{item.content.updatedAt='2031-02-01T00:00:00Z';},
    item=>{delete item.f0;},
    item=>{item.f4.field.id='FIELD7';},
    item=>{item.f1=item.f4;}
  ]) await assert.rejects(readGithub(provider((r,n)=>{if(n===2)mutate(r.data.nodes[0]);}),signal));
  await assert.rejects(readGithub(provider(),signal,['MISSING']));
  for (const changeDuring of [4,5]) {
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
