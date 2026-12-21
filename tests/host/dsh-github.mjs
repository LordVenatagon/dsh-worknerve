// Explicit local test only. Never run on CI. Do not print assertions, URLs,
// traces, private fields, browser output, host output, errors or responses.
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtemp, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

const history = process.argv[3] === '--history';
if (process.env.CI || process.argv[2] !== '--confirm-read' || process.argv.length !== (history ? 4 : 3) ||
    !process.env.WORKNERVE_DSH_DESKTOP_ROOT) {
  console.error('Local GitHub read requires --confirm-read and an installed DSH profile.');
  process.exit(2);
}
const root = resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const scratch = await realpath(tmpdir());
const state = await mkdtemp(join(scratch,'worknerve-github-'));
let stage = 'setup';
function check(value) { if (!value) throw Error(); }
const step = key => { stage = key; };
async function trial(restart) {
  const child = spawn(process.execPath,['scripts/trial-dsh-workbench.mjs','--github',...(history?['--history']:[]),'--state',state],
    {cwd:root,windowsHide:true,stdio:['pipe','pipe','ignore']});
  const exit = new Promise(resolve=>child.once('close',resolve));
  let browser;
  let output = '';
  child.stdout.setEncoding('utf8').on('data',chunk=>{ output+=chunk; });
  child.stdin.on('error',()=>{});
  async function wait(rx,timeout=35000) {
    for (let start=Date.now();Date.now()-start<timeout;) {
      if (child.exitCode!==null) throw Error();
      const result=output.match(rx);
      if (result) return result[1];
      await delay(80);
    }
    throw Error();
  }
  const send = command => { output='';child.stdin.write(command+'\n'); };
  try {
    step('boot');
    const url = await wait(/^WorkNerve 试用 URL:\s*(http:\/\/127\.0\.0\.1:\d+\S*)\r?\n/m);
    step('browser');
    const origin = new URL(url).origin;
    browser = await chromium.launch({channel:'chrome',headless:true,
      env:{SystemRoot:process.env.SystemRoot,WINDIR:process.env.SystemRoot,PATH:join(process.env.SystemRoot,'System32'),
        USERPROFILE:process.env.USERPROFILE,APPDATA:state,LOCALAPPDATA:process.env.LOCALAPPDATA,
        ProgramFiles:process.env.ProgramFiles,ProgramData:process.env.ProgramData,TEMP:state,TMP:state},
      args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--disable-background-networking',
        '--disable-component-update','--disable-sync','--no-proxy-server','--disable-default-apps','--no-first-run']});
    step('context');
    const context = await browser.newContext({ locale: 'zh-CN', viewport:{width:1440,height:900},serviceWorkers:'block'});
    let errors=0;
    await context.route('**/*',route=>{
      if (new URL(route.request().url()).origin===origin) return route.continue();
      errors++; return route.abort();
    });
    await context.routeWebSocket('**/*',ws=>{
      if (new URL(ws.url()).origin===origin.replace('http:','ws:')) ws.connectToServer();
      else {errors++;ws.close();}
    });
    const page=await context.newPage();
    page.on('pageerror',()=>errors++);
    page.setDefaultTimeout(11000);
    const button=name=>page.getByRole('button',{name,exact:true});
    const click=name=>button(name).click();
    const workspace=async (path='',status=200)=>{
      const response=await page.request.get(origin+'/__worknerve_next/workspace'+path);
      check(response.status()===status);
      return (await response.json()).snapshot;
    };
    const open=async()=>{
      const entry=button('需求动态'),sidebar=button('打开侧边栏');
      await entry.or(sidebar).first().waitFor();
      if (!await entry.isVisible()) await sidebar.click();
      await entry.click();
    };
    step('owner');
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:20000});
    await click('继续');
    await open();
    step('before-consent');
    await page.locator('[data-mp-state=personal]').waitFor();
    await workspace('',403);
    const forbidden=await page.evaluate(async()=> (await fetch('/__worknerve_next/control',
      {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'grant'})})).status);
    check(forbidden===403);
    step('first-read');
    const started=Date.now();
    send('authorize');
    const received=await wait(/^GitHub (updated|unchanged|unavailable|actions)　/m,165000);
    check(received!=='unavailable');
    step('authorized');
    if (restart) check((await wait(/^GitHub (updated|unchanged|unavailable)　/m,165000))!=='unavailable');
    await click('重新连接并读取');
    await page.locator('[data-mp-app=github]').waitFor();
    console.log('PASS authorized installed workspace', Date.now()-started, 'ms');
    step('final-read');
    check((await wait(/^GitHub (updated|unchanged|unavailable)　/m,165000))!=='unavailable');
    const snapshot=await workspace();
    const data=snapshot.repository;
    for (const collection of ['requirements','systems','documents','people','events','evidence','edges','agentActivities'])
      check(snapshot[collection].length===0);
    check(!snapshot.calendar && !snapshot.workCalendar && !data.pending && data.issues.length && !data.missingRuns.length);
    const viewer=(await (await page.request.get(origin+'/__worknerve_next/viewer')).json()).viewer;
    check(viewer.nativeSession===true && !viewer.personId && !viewer.binding);
    check(data.runs.length && data.pulls.length && data.issues.some(i=>i.number===2&&i.project));
    await workspace('?version=1',400);
    if (restart) {
      step('restart');
      check(snapshot.version>=2);
      await delay(Math.max(0,10500-(Date.now()-started)));
      send('refresh');
      await wait(/^GitHub (reading)　/m);
      send('revoke');
      await page.locator('[data-mp-state=personal]').waitFor();
      await workspace('',403);
      console.log('PASS persisted workspace and interrupted read');
      return;
    }
    step('visible-projection');
    const row=page.locator('[data-github-item="2"]');
    await row.click();
    step('private-parity');
    const subject=data.issues.find(i=>i.number===2);
    const summaryResponse=await page.request.get(origin+'/__worknerve_next/workspace?requirementId='+
      encodeURIComponent('gh:'+data.databaseId+':'+subject.id));
    const {publicSummary}=await summaryResponse.json();
    check(publicSummary.repository.number===2 && !publicSummary.currentPlan && !publicSummary.project);
    const details=page.locator('[data-github-selected="2"]');
    for (const [field,entry] of Object.entries(subject.project.fields)) {
      const value=await details.locator('[data-project-field="'+field+'"] dd').innerText();
      check(value===(entry.value??'未填写'));
    }
    step('no-synthetic');
    check(!await page.locator('[data-label="R-101"],[data-associate="R-101"],[data-github-item="R-101"]').count());
    check(data.coverage.history===history && ![...data.issues,...data.pulls].some(row=>[10,21,33].includes(row.number)));
    const target=data.pulls.find(p=>p.refs.includes(2) && p.merge && (!history || p.number===138));
    if (history) {
      step('historical-references');
      check(!data.issues.some(row=>row.number===108));
      await details.locator('[data-related="116"]').click();
      const closed=page.locator('[data-github-selected="116"]');
      check((await closed.innerText()).includes('关闭未合入'));
      await closed.locator('[data-related="108"]').click();
      await page.locator('[data-github-selected="108"]').waitFor();
      await click('← 返回 #116');
      await click('← 返回 #2');
    }
    step('link-target');
    check(target);
    await details.locator('[data-related="'+target.number+'"]').click();
    step('run-evidence');
    await page.locator('[data-runs="push"]').waitFor();
    check(await page.locator('[data-runs="push"] .gh-run').count() ===
      data.runs.filter(r=>r.sha===target.merge&&r.event==='push').length);
    await click('← 返回 #2');
    await page.setViewportSize({width:900,height:780});
    await details.waitFor();
    check(await page.locator('.wn-gh').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.setViewportSize({width:1440,height:900});
    step('native-link');
    await details.locator('[data-associate]').click();
    await click('关联并设为主目标');
    await click('确认设为主目标');
    await button('取消主目标').waitFor();
    await click('回到会话');
    step('native-read');
    await page.locator('[contenteditable=true]').first().click();
    await page.keyboard.insertText('核对当前公开事项');
    await page.keyboard.press('Enter');
    await page.getByText(/GitHub 只读 · 公开事项 #2/).first().waitFor();
    if (history) {
      const ask=async (prompt,expected)=>{
        await page.locator('[contenteditable=true]').first().click();
        await page.keyboard.insertText(prompt);
        await page.keyboard.press('Enter');
        await page.getByText(expected).first().waitFor();
      };
      step('bound-public-head');
      await ask('核对 PR #138',target.head);
      await page.getByText(target.merge).first().waitFor();
      step('outside-direct-references');
      await ask('核对 PR #41','本次范围未核实到对所选事项的直接首行 Refs 引用');
    }
    await click('业务关联');
    await page.locator('[data-open-business]').first().click();
    await details.waitFor();
    step('refresh');
    await delay(Math.max(0,10500-(Date.now()-started)));
    send('refresh');
    check((await wait(/^GitHub (updated|unchanged|unavailable)　/m,165000))!=='unavailable');
    const next=await workspace();
    check(next.version>=snapshot.version && !next.repository.pending);
    await details.waitFor();
    check(!errors);
    console.log('PASS Project fields, source runs, native link, offline Turn, reverse navigation and refresh');
  } finally {
    await browser?.close();
    if (child.exitCode===null) child.stdin.end('q\n');
    await Promise.race([exit,delay(13000,undefined,{ref:false})]);
    if (child.exitCode===null) child.kill();
  }
}
try {
  await trial(false);
  await trial(true);
} catch {
  console.log('FAIL '+stage);
  process.exitCode=1;
} finally {
  if (dirname(state)===scratch && state.startsWith(join(scratch,'worknerve-github-')))
    await rm(state,{recursive:true,force:true,maxRetries:4,retryDelay:250}).catch(()=>{ console.log('FAIL cleanup');process.exitCode=1; });
}
