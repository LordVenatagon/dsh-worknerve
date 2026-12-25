import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeSetupIntent,
  assembleEnterpriseSubstrate,
  buildSetupAssemblyInput,
  buildSetupIntentLlmPrompt
} from '../../packages/worknerve/src/index.ts';

test('analyzeSetupIntent: scan-local detects local environment probe intents without URLs', () => {
  for (const prompt of [
    '扫描本机看看有哪些已登录的平台',
    '检测本机环境并探测本机登录状态',
    'scan local credentials and probe local tools'
  ]) {
    const res = analyzeSetupIntent(prompt, { hasInstalledEnterprise: false });
    assert.equal(res.kind, 'scan-local', `expected scan-local for "${prompt}"`);
    assert.equal(res.platforms.length, 0);
    assert.equal(res.rawUrls.length, 0);
  }
});

test('analyzeSetupIntent & buildSetupAssemblyInput: starter-template builds valid 3-platform starter manifest', async () => {
  const analysis = analyzeSetupIntent('试用基础企业模板，企业名称：AcmeTech', {
    hasInstalledEnterprise: false
  });
  assert.equal(analysis.kind, 'starter-template');
  assert.equal(analysis.enterpriseName, 'AcmeTech');
  assert.deepEqual(
    analysis.platforms.map(p => p.pluginId),
    ['enterprise.custom.portal', 'public.gitlab', 'public.jenkins']
  );

  const input = buildSetupAssemblyInput(analysis);
  assert.equal(input.packageId, 'enterprise.acmetech.adapter');
  assert.equal(input.packageVersion, '1.0.0');
  assert.equal(input.scope, 'enterprise');
  assert.equal(input.topology.length, 3);
  assert.equal(input.authorities.length, 3);
  assert.ok(input.fixtures.length >= 2);

  // Verify editedUrls overrides target URLs and updates allowedHosts + scopeConfig.baseUrl
  const editedInput = buildSetupAssemblyInput(analysis, {
    editedUrls: {
      'gitlab-main': 'https://git.acme.internal/payments/core',
      'jenkins-main': 'https://ci.acme.internal/job/pay-release'
    }
  });
  const gitlab = editedInput.topology.find(t => t.sourceInstanceId === 'gitlab-main');
  const jenkins = editedInput.topology.find(t => t.sourceInstanceId === 'jenkins-main');
  assert.deepEqual(gitlab?.allowedHosts, ['git.acme.internal']);
  assert.deepEqual(gitlab?.scopeConfig?.projects, ['payments/core']);
  assert.deepEqual(jenkins?.allowedHosts, ['ci.acme.internal']);
  assert.deepEqual(jenkins?.scopeConfig?.jobs, ['pay-release']);

  // Must assemble cleanly through assembleEnterpriseSubstrate
  const assembled = await assembleEnterpriseSubstrate(editedInput);
  assert.equal(assembled.ok, true, `assemble failed: ${assembled.ok ? '' : JSON.stringify(assembled.error)}`);
});

test('analyzeSetupIntent & buildSetupAssemblyInput: connect-urls parses GitLab + Jenkins + Confluence with correct plugins & authModes', async () => {
  const prompt = [
    '帮我接入企业数据源：',
    'GitLab https://gitlab.corp.example/pay/core ，',
    'Jenkins https://jenkins.corp.example/job/pay-sit ，',
    'Confluence 知识库 https://wiki.corp.example/wiki (SSO浏览器登录)'
  ].join('');
  const analysis = analyzeSetupIntent(prompt, { hasInstalledEnterprise: false });
  assert.equal(analysis.kind, 'connect-urls');
  assert.equal(analysis.rawUrls.length, 3);
  assert.equal(analysis.platforms.length, 3);

  const gitlab = analysis.platforms.find(p => p.pluginId === 'public.gitlab');
  const jenkins = analysis.platforms.find(p => p.pluginId === 'public.jenkins');
  const confluence = analysis.platforms.find(p => p.pluginId === 'public.confluence');

  assert.ok(gitlab, 'GitLab hint should be detected');
  assert.equal(gitlab.baseUrl, 'https://gitlab.corp.example/pay/core');
  assert.equal(gitlab.authMode, 'token');
  assert.equal(gitlab.sourceInstanceId, 'gitlab-main');

  assert.ok(jenkins, 'Jenkins hint should be detected');
  assert.equal(jenkins.baseUrl, 'https://jenkins.corp.example/job/pay-sit');
  assert.equal(jenkins.authMode, 'token');
  assert.equal(jenkins.sourceInstanceId, 'jenkins-main');

  assert.ok(confluence, 'Confluence hint should be detected');
  assert.equal(confluence.baseUrl, 'https://wiki.corp.example/wiki');
  assert.equal(confluence.authMode, 'browser-session');
  assert.equal(confluence.sourceInstanceId, 'confluence-main');

  const input = buildSetupAssemblyInput(analysis, { enterpriseName: 'CorpExample' });
  assert.equal(input.packageId, 'enterprise.corpexample.adapter');
  assert.equal(input.topology.length, 3);
  const confTopo = input.topology.find(t => t.pluginId === 'public.confluence');
  assert.equal(confTopo?.scopeConfig?.baseUrl, 'https://wiki.corp.example/wiki');
  assert.deepEqual(confTopo?.allowedHosts, ['wiki.corp.example']);

  const assembled = await assembleEnterpriseSubstrate(input);
  assert.equal(assembled.ok, true, `assemble failed: ${assembled.ok ? '' : JSON.stringify(assembled.error)}`);
});

test('analyzeSetupIntent: excludes adjacent full-width Chinese brackets and punctuation from URLs', () => {
  const prompt = '接入 Confluence 知识库 https://wiki.corp.example/wiki（SSO浏览器登录）、【https://gitlab.corp.example/pay/core】；《https://jenkins.corp.example/job/pay-sit》：';
  const analysis = analyzeSetupIntent(prompt, { hasInstalledEnterprise: false });
  assert.equal(analysis.kind, 'connect-urls');
  assert.deepEqual(analysis.rawUrls, [
    'https://wiki.corp.example/wiki',
    'https://gitlab.corp.example/pay/core',
    'https://jenkins.corp.example/job/pay-sit'
  ]);
  const confluence = analysis.platforms.find(p => p.pluginId === 'public.confluence');
  assert.ok(confluence, 'Confluence hint should be detected');
  assert.equal(confluence.baseUrl, 'https://wiki.corp.example/wiki');
  assert.equal(confluence.authMode, 'browser-session');
});

test('analyzeSetupIntent & buildSetupAssemblyInput: add-or-edit-source merges new & edited sources into existing manifest', async () => {
  // Build initial baseline manifest (GitLab + Jenkins)
  const initialAnalysis = analyzeSetupIntent(
    '接入 GitLab https://gitlab-v1.corp.example/team/app 和 Jenkins https://ci.corp.example/job/app-sit',
    { hasInstalledEnterprise: false }
  );
  const initialAssembled = await assembleEnterpriseSubstrate(
    buildSetupAssemblyInput(initialAnalysis, { enterpriseName: 'MergeCorp' })
  );
  assert.equal(initialAssembled.ok, true);
  const existingManifest = initialAssembled.value.manifest;
  const existingSources = existingManifest.topology.map(t => ({
    sourceInstanceId: t.sourceInstanceId,
    pluginId: t.pluginId,
    displayName: t.label,
    baseUrl: typeof t.scopeConfig?.baseUrl === 'string' ? t.scopeConfig.baseUrl : undefined
  }));

  // 1) Replace URL of existing gitlab-main in running mode
  const editAnalysis = analyzeSetupIntent(
    '把 gitlab-main 的地址更换为 https://gitlab-v2.corp.example/team/app',
    { hasInstalledEnterprise: true, existingSources }
  );
  assert.equal(editAnalysis.kind, 'add-or-edit-source');
  assert.equal(editAnalysis.wantsReplaceUrlFor, 'gitlab-main');
  assert.equal(editAnalysis.platforms.length, 1);
  assert.equal(editAnalysis.platforms[0]?.sourceInstanceId, 'gitlab-main');

  const mergedEditInput = buildSetupAssemblyInput(editAnalysis, { existingManifest });
  assert.equal(mergedEditInput.packageId, existingManifest.packageId);
  assert.equal(mergedEditInput.packageVersion, '1.0.1');
  assert.equal(mergedEditInput.topology.length, 2, 'should replace in-place, not duplicate');
  const updatedGitlab = mergedEditInput.topology.find(t => t.sourceInstanceId === 'gitlab-main');
  assert.deepEqual(updatedGitlab?.allowedHosts, ['gitlab-v2.corp.example']);
  assert.equal(updatedGitlab?.scopeConfig?.baseUrl, 'https://gitlab-v2.corp.example');
  const untouchedJenkins = mergedEditInput.topology.find(t => t.sourceInstanceId === 'jenkins-main');
  assert.deepEqual(untouchedJenkins?.allowedHosts, ['ci.corp.example']);

  const editedAssembled = await assembleEnterpriseSubstrate(mergedEditInput);
  assert.equal(editedAssembled.ok, true);

  // 2) Append a new enterprise calendar (.ics) + Confluence source onto the existing manifest
  const addAnalysis = analyzeSetupIntent(
    '再接企业工作日历 https://cal.corp.example/work.ics 和知识库 https://wiki.corp.example/wiki',
    { hasInstalledEnterprise: true, existingSources }
  );
  assert.equal(addAnalysis.kind, 'add-or-edit-source');
  assert.equal(addAnalysis.platforms.length, 2);

  const mergedAddInput = buildSetupAssemblyInput(addAnalysis, {
    existingManifest: editedAssembled.value.manifest
  });
  assert.equal(mergedAddInput.packageVersion, '1.0.2');
  assert.equal(mergedAddInput.topology.length, 4, 'existing 2 + newly added 2');
  assert.ok(mergedAddInput.calendarPolicy, 'adding public.ical should populate default calendarPolicy');
  assert.equal(mergedAddInput.authorities.length, 4);

  const addedAssembled = await assembleEnterpriseSubstrate(mergedAddInput);
  assert.equal(addedAssembled.ok, true);
});

test('analyzeSetupIntent: diagnose-connection detects troubleshooting queries', () => {
  for (const prompt of [
    '为什么连不上 GitLab？',
    '怎么登录公司需求平台，凭证过期了怎么办',
    'check connection status and unreachable sources'
  ]) {
    const res = analyzeSetupIntent(prompt, { hasInstalledEnterprise: true });
    assert.equal(res.kind, 'diagnose-connection', `expected diagnose-connection for "${prompt}"`);
  }
});

test('analyzeSetupIntent: normal daily business map Q&A returns none (both cold & running)', () => {
  const existingSources = [
    { sourceInstanceId: 'gitlab-main', pluginId: 'public.gitlab', displayName: 'GitLab 代码仓', baseUrl: 'https://gitlab.corp.example' }
  ];
  for (const prompt of [
    '本周有哪些高风险阻塞需求？',
    'REQ-2026-01 最近的交付进度与排期窗口是什么？',
    '统计我负责的待办任务按截止日期排序',
    'What requirements are scheduled before the next freeze window?'
  ]) {
    const runningRes = analyzeSetupIntent(prompt, { hasInstalledEnterprise: true, existingSources });
    assert.equal(runningRes.kind, 'none', `expected none (running) for "${prompt}"`);
    assert.equal(runningRes.reason, 'business-map-qa');

    const coldRes = analyzeSetupIntent(prompt, { hasInstalledEnterprise: false });
    assert.equal(coldRes.kind, 'none', `expected none (cold) for "${prompt}"`);
  }
});

test('buildSetupIntentLlmPrompt scrubs secret tokens and formats existing sources cleanly', () => {
  const out = buildSetupIntentLlmPrompt(
    '接入 GitLab https://gitlab.corp.example token=ghp_1234567890abcdefghijklmnop123456',
    [{ sourceInstanceId: 'jenkins-main', pluginId: 'public.jenkins', displayName: 'Jenkins', baseUrl: 'https://ci.corp.example' }]
  );
  assert.ok(out.includes('jenkins-main'));
  assert.ok(!out.includes('ghp_1234567890abcdefghijklmnop123456'), 'secret token must be scrubbed');
});
