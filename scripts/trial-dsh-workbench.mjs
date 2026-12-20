#!/usr/bin/env node
// WorkNerve temporary-profile manual trial launcher (#106/#111 follow-up).
// Starts the real installed DSH Web Host with an isolated temporary DSH_HOME
// and profile, loads the formal built @worknerve/dsh-plugin package, and uses
// built-in data or its own opt-in loopback provider. Never inherit a URL.
// It never touches the user's daily DSH_HOME/profile and only cleans state it
// created itself.

import { spawn } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { access, cp, mkdir, mkdtemp, readdir, realpath, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const markerName = '.worknerve-dsh-trial.json';
const profileName = 'worknerve-trial';
const packageName = '@worknerve/dsh-plugin';
const disabledPlugins = [
  'session-log-deepseek', 'session-telemetry-otel', 'otel', 'llm-deepseek',
  'llm-deepseek-account', 'llm-pi-ai', 'web-search-deepseek'
];

const offlinePlugins = [
  'desktop-product-telemetry', 'product-analytics', 'session-title-llm', 'upstream-skills', 'tool-bash',
  'tool-pwsh', 'tool-web', 'tool-workflow', 'tool-subagent', 'tool-subagent-control', 'tool-agent-team',
  'tool-skill', 'agent-instructions', 'deepseek-chat-import'
];

function usage() {
  return [
    'WorkNerve 临时 DSH Web 手动试用启动器',
    '',
    '用法:',
    '  node scripts/trial-dsh-workbench.mjs [--state <目录>] [--keep-state] [--agent] [--r101 | --live-r101 [--rollover | --audit orchid|cedar]]',
    '  node scripts/trial-dsh-workbench.mjs --github [--history] [--state <本机专用目录>]',
    '  node scripts/trial-dsh-workbench.mjs --adapter-trial zhou|lin [--schedule-review] [--state <目录>]',
    '  node scripts/trial-dsh-workbench.mjs --verification-trial [--state <目录>]',
    '  node scripts/trial-dsh-workbench.mjs --task-trial [--state <目录>]',
    '  node scripts/trial-dsh-workbench.mjs --workshop [--state <目录>]',
    '  node scripts/trial-dsh-workbench.mjs --package-trial <成员> [--from-workshop <导出目录>] [--state <目录>]',
    '',
    '环境:',
    '  WORKNERVE_DSH_DESKTOP_ROOT  已授权安装的 DSH Desktop 目录（已验证 D:\\tools\\dsh）',
    '  可选 WORKNERVE_DSH_WORKBENCH_TRACE=1 显示 Host 固定状态追踪（不含凭据）',
    '',
    '选项:',
    '  --state <目录>   使用指定隔离状态目录（首次可为空/不存在；退出后保留，便于重启继续）',
    '  --keep-state     默认自动临时目录在退出时保留（重启时用打印的 --state 路径继续）',
    '  --history       与 --github 同用，扩展为最近更新的 200 个事项和 240 个 PR。',
    '  --github        仅当前仓库和 Project #1 的指定字段，终端 authorize 后用本机 gh 读取。',
    '  --agent         在独立试用目录启用原生会话及离线固定响应，只读关联业务',
    '  --adapter-trial  独立 Cedar 个人试用，含离线原生会话。启用前不读取业务。',
    '  --package-trial  安装预置的合成变更台制品，成员及范围取自本机独立演练许可。',
    '  --workshop       在安装版 DSH 原生会话核对合成排期证据，冻结并交独立验证。',
    '  --from-workshop  仅取导出的 schedule.json 和 report.json，仍须精确符合原有演练许可。',
    '  --schedule-review  独立 Cedar 流程变更演练，使用新的个人目录，保留原有试用。',
    '  --verification-trial  两条合成流水线分别验证 R-101，含离线原生会话。',
    '  --task-trial  在本机离线会话分别关联星港、青禾的 TASK-209。',
    '  --adapter-json   个人试用的终端命令返回机器可读结果，供自动复跑。',
    '  --r101          试用旧版单需求 Atlas，默认打开多需求业务地图',
    '  --live-r101     从 18 日开始，独立合成源自动发布两次改期、文档新版和实施记录',
    '  --audit <组织>   配合 --live-r101，从变更台读取两次改期，组织为 orchid 或 cedar',
    '  --rollover      配合 --live-r101，改期后暂停来源，约 45 秒和 60 秒自动跨日',
    '  --help, -h       显示帮助',
    '',
    '默认不指定 --state 时，脚本在系统临时目录创建独立 DSH_HOME/profile；',
    '退出（输入 q 回车或 Ctrl+C）会停止自己启动的 Host 并清理该临时目录。',
    '脚本不会读写日常 DSH_HOME/profile。--live-r101 和个人试用均只启动自己的本机合成源。',
    '需要先在仓库根运行 pnpm install --frozen-lockfile 和 pnpm build。'
  ].join('\n');
}

function parseArgs(argv) {
  let explicitState;
  let keepState = false;
  let help = false;
  let legacy = false;
  let live = false;
  let agent = false;
  let audit;
  let cedar, review = false;
  let verification = false, tasks = false;
  let handoff, fromWorkshop, workshop = false;
  let github = false, history = false;
  let machine = false;
  let rollover = false;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') help = true;
    else if (arg === '--keep-state') keepState = true;
    else if (arg === '--agent') agent = true;
    else if (arg === '--history') history = true;
    else if (arg === '--github') { github = true; agent = true; }
    else if (arg === '--adapter-json') machine = true;
    else if (arg === '--schedule-review') review = true;
    else if (arg === '--task-trial') { tasks = true; agent = true; }
    else if (arg === '--workshop') { workshop = true; agent = true; }
    else if (arg === '--from-workshop') {
      const value = argv[++index];
      if (fromWorkshop || !value || value.startsWith('--')) throw Error('--from-workshop 需要一个导出目录');
      fromWorkshop = resolve(value);
    }
    else if (arg === '--verification-trial') { verification = true; agent = true; }
    else if (arg === '--package-trial') {
      if (handoff || !argv[index + 1] || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(argv[index + 1]))
        throw Error('--package-trial 需要指定演练成员');
      handoff = argv[++index];
      agent = true;
    }
    else if (arg === '--adapter-trial') {
      if (cedar || !['zhou', 'lin'].includes(argv[index + 1])) throw Error('--adapter-trial 需要指定 zhou 或 lin');
      cedar = argv[++index];
      agent = true;
    }
    else if (arg === '--r101') legacy = true;
    else if (arg === '--live-r101') live = true;
    else if (arg === '--audit') {
      if (audit || !['orchid', 'cedar'].includes(argv[index + 1])) throw Error('--audit 需要指定 orchid 或 cedar');
      audit = argv[++index];
    }
    else if (arg === '--rollover') rollover = true;
    else if (arg === '--state') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw Error('--state 需要一个目录参数');
      explicitState = resolve(value);
      index += 1;
    } else {
      throw Error('未知参数: ' + arg);
    }
  }
  if (legacy && agent) throw Error('--agent 只适用于业务地图');
  if (legacy && live) throw Error('--live-r101 只适用于业务地图');
  if (rollover && !live) throw Error('--rollover 需要 --live-r101');
  if (audit && (!live || rollover)) throw Error('--audit 仅可与 --live-r101 组合使用');
  if (review && !cedar) throw Error('--schedule-review 需要 --adapter-trial');
  const personal = handoff ?? cedar;
  if (fromWorkshop && !handoff) throw Error('--from-workshop 只适用于 --package-trial');
  if (workshop && (personal || tasks || verification || live || github)) throw Error('接入工程仅可在独立的离线试用中运行');
  if (tasks && (verification || personal || live || github)) throw Error('同号任务演练需独立来源和状态目录');
  if (verification && (personal || live || github)) throw Error('验证演练需独立来源和状态目录');
  if (personal && (legacy || audit || live || rollover || (cedar && handoff))) throw Error('个人试用需独立来源和状态目录');
  if (history && !github) throw Error('--history 只适用于 --github');
  if (github && (personal || live || audit || rollover || legacy || machine))
    throw Error('GitHub 只读模式必须使用单独的启动参数和状态目录');
  if (machine && !personal) throw Error('--adapter-json 只适用于个人接入');
  return { explicitState, keepState, help, legacy, live, rollover, audit, agent, cedar, handoff, personal, machine, github, history, review, verification, tasks, workshop, fromWorkshop };
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(String(error.message ?? error));
  console.error(usage());
  process.exit(1);
}
if (options.help) {
  console.log(usage());
  process.exit(0);
}

const desktopRoot = process.env.WORKNERVE_DSH_DESKTOP_ROOT;
if (typeof desktopRoot !== 'string' || desktopRoot.trim() === '') {
  console.error('缺少环境变量 WORKNERVE_DSH_DESKTOP_ROOT。');
  console.error('PowerShell 示例: $env:WORKNERVE_DSH_DESKTOP_ROOT = "D:\\tools\\dsh"');
  console.error(usage());
  process.exit(1);
}

const builtPackage = join(root, 'packages', 'dsh-plugin', 'dist', options.workshop ? 'workshop' : 'dsh');
for (const file of options.workshop ? ['host.js', 'package.json'] : ['host.js', 'client.js', 'package.json']) {
  if (!existsSync(join(builtPackage, file))) {
    console.error('未找到正式产品构建产物: ' + join(builtPackage, file));
    console.error('请先在仓库根运行: pnpm install --frozen-lockfile; pnpm build');
    process.exit(1);
  }
}

const trace = !options.github && process.env.WORKNERVE_DSH_WORKBENCH_TRACE === '1';
let stateDir;
let ephemeral = false;
let source;
let distribution;
let workshop;
let imported;
let profileLease;
let githubTerminal;
let clockStart;
let removeStateOnExit = false;
let child;
let childExit = Promise.resolve();
let stopping = false;
let shuttingDown;
let rl;
let url;
let hostReady = false;
let outputBuffer = '';
let stderrTail = '';
let launchUrl;
let resolveReady;
let rejectReady;
const ready = new Promise((resolvePromise, rejectPromise) => {
  resolveReady = resolvePromise;
  rejectReady = rejectPromise;
});

function emitTrace(line) {
  if (trace && /^(?:WORKNERVE_DSH_|WORKNERVE_NEXTGEN_)[A-Z_]+(?:\s|$)/.test(line)) process.stdout.write(line + '\n');
}

function handleHostLine(line) {
  emitTrace(line);
  const urlMatch = line.match(/^dsh web:\s+(http:\/\/127\.0\.0\.1:\d+\S*)/);
  if (urlMatch) url = urlMatch[1];
  if (line.includes('WORKNERVE_DSH_WORKBENCH_READY')) hostReady = true;
  if (url && hostReady && launchUrl === undefined) {
    launchUrl = url;
    resolveReady(launchUrl);
  }
}

async function prepareState() {
  if (options.explicitState) {
    stateDir = options.explicitState;
    if (existsSync(stateDir)) {
      const entries = await readdir(stateDir);
      if (entries.length > 0 && !existsSync(join(stateDir, markerName))) {
        throw Error('拒绝使用非空且不是 WorkNerve 试用状态的 --state 目录: ' + stateDir);
      }
    } else {
      await mkdir(stateDir, { recursive: true });
    }
    ephemeral = false;
  } else {
    await mkdir(join(tmpdir(), 'worknerve-dsh-trial-root'), { recursive: true });
    stateDir = await realpath(await mkdtemp(join(tmpdir(), 'worknerve-dsh-trial-')));
    ephemeral = true;
  }
  removeStateOnExit = ephemeral && !options.keepState;
  stateDir = await realpath(stateDir);
  const marker = join(stateDir, markerName);
  if (existsSync(marker)) {
    const prior = JSON.parse(await readFile(marker, 'utf8'));
    if (!!prior.workshop !== options.workshop) throw Error('接入工程须使用独立状态目录，重启时保留 --workshop');
    if (!!prior.github !== options.github || !!prior.history !== options.history) throw Error('GitHub 只读模式需要独立的本机状态目录');
    if (!!prior.tasks !== options.tasks) throw Error('同号任务演练需独立状态目录，重启时保留 --task-trial');
    if (!!prior.verification !== options.verification) throw Error('验证演练需独立状态目录，重启时保留 --verification-trial');
    if (prior.cedar !== options.cedar || !!prior.scheduleReview !== options.review || prior.handoff !== options.handoff)
      throw Error('个人接入请使用该成员独立的试用状态目录');
    if (prior.kind !== 'worknerve-dsh-trial-state' || !!prior.offlineNative !== options.agent)
      throw Error('原生会话演练请使用单独的试用状态目录，重启时保留 --agent');
  } else {
    await writeFile(marker, JSON.stringify({
      kind: 'worknerve-dsh-trial-state', version: 1, offlineNative: options.agent, cedar: options.cedar, scheduleReview: options.review,
      workshop: options.workshop || undefined, handoff: options.handoff, github: options.github || undefined, history: options.history || undefined, verification: options.verification || undefined, tasks: options.tasks || undefined, createdAt: new Date().toISOString()
    }, null, 2) + '\n', { flag: 'wx' });
    if (options.cedar) for (const name of ['cedar-1.json', 'cedar-2.json']) {
      await writeFile(join(stateDir, name), await readFile(join(root, 'scripts', 'trial-assets', name)), { flag: 'wx' });
    }
    if (options.handoff)
      await writeFile(join(stateDir, 'schedule.json'), imported ?? distribution.distributed(), { flag: 'wx' });
  }
  if (options.personal || options.github || options.tasks || options.workshop) {
    // Acquire before replacing the copied plugin, not just when the Host
    // eventually opens the business database. A crash releases the lock.
    const { DatabaseSync } = await import('node:sqlite');
    profileLease = new DatabaseSync(join(stateDir, '.cedar-launch.sqlite'), { allowExtension: false });
    try { profileLease.exec('BEGIN EXCLUSIVE'); }
    catch { throw Error('该成员的试用目录已在使用中'); }
  }
}

async function prepareProfile() {
  const profile = join(stateDir, 'profiles', profileName);
  const plugin = join(profile, 'node_modules', '@worknerve', 'dsh-plugin');
  const temp = join(stateDir, 'temp');
  await mkdir(temp, { recursive: true });
  await rm(plugin, { recursive: true, force: true });
  await mkdir(plugin, { recursive: true });
  await cp(builtPackage, plugin, { recursive: true });
  if (options.agent) {
    for (const dir of options.workshop ? ['sessions', 'documents'] : ['sessions', '交付演练', '核对演练', 'documents'])
      await mkdir(join(stateDir, dir), { recursive: true });
    await rename(join(plugin, 'host.js'), join(plugin, 'worknerve.js'));
    await cp(join(root, 'scripts', 'trial-native-tape.mjs'), join(plugin, 'tape.js'));
    await cp(join(root, 'scripts', options.workshop ? 'trial-workshop-host.mjs' : 'trial-native-agent.mjs'), join(plugin, 'host.js'));
  }
  await writeFile(join(profile, 'package.json'), JSON.stringify({
    name: 'worknerve-trial-profile', private: true,
    dependencies: { [packageName]: '0.0.0' },
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } }
  }, null, 2) + '\n');
  await writeFile(join(profile, 'cordis.patch.yml'), [
    ...[...disabledPlugins, ...(options.agent ? offlinePlugins : [])].map(id => '- id: ' + id + '\n  disabled: true'),
    // DSH otherwise resolves the OS Documents folder, outside this trial.
    '- id: workspace-controller\n  config:\n    documentsDirectory: ' + JSON.stringify(join(stateDir, 'documents')),
    ...(options.agent ? [
      // Web mounts agent-instructions again inside its per-session presets.
      // The offline provider needs only the host's fixed tool. Keep child
      // plugins out of this isolated profile, including repository discovery.
      ...Object.entries({ standard: 1, ptc: 3, cordis: 5 }).map(([id, order]) =>
        '- id: preset-' + id + '\n  config:\n    id: ' + id + '\n    order: ' + order + '\n    plugins: []'),
      '- id: agent-default-model\n  config:\n    provider: worknerve-local-tape\n    model: fixed-responses',
      '- id: tool-registry-native\n  config:\n    allow: ' +
        JSON.stringify([options.workshop ? 'worknerve_schedule_workshop' : 'worknerve_current_business'])
    ] : []),
    '- insert:\n    - id: worknerve-trial\n      name: ' + JSON.stringify(packageName)
  ].join('\n') + '\n');
  return { profile, temp, dbPath: join(stateDir, 'worknerve-trial-r101.sqlite') };
}

function showReadyInstructions({ executable, desktop, dbPath, temp, profile }) {
  console.log('');
  if (options.workshop) {
    console.log('WorkNerve 试用 URL: ' + launchUrl);
    console.log('仅在本机打开，请勿分享地址。点「继续」，在默认工作区新会话发「核对 linden」，按回复补证并选择冻结。');
    console.log('试用状态目录: ' + stateDir);
    console.log('验证通过后仅复制 exports 下对应目录的两个文件。工程记录、样本和会话不得交给成员。');
    console.log(removeStateOnExit ? '输入 q 退出并清理，请先复制需要的导出目录。' : '输入 q 退出。重启请保留 --workshop 和同一 --state 目录。');
    return;
  }
  if (options.github) {
    console.log('GitHub 只读 · LordVenatagon/dsh-worknerve · 安装版 DSH 独立工作区');
    console.log('WorkNerve 试用 URL: ' + launchUrl);
    console.log('请仅在本机打开，不要分享此地址。终端不会显示来源内容。');
    console.log(options.history ? '历史核对 · 最近更新的 200 个事项、240 个 PR 和 #2 原生子项。' : '轻量核对 · 开放与跟踪事项、#2 原生子项和最近 12 个 PR。');
    console.log('输入 authorize 授权本机 gh 读取以上公开记录、检查及对应 Project #1 的计划、实际日期和状态。跳过封存和暂停项。');
    console.log('读取完成后在需求动态重新连接。refresh 重新核对，status 查授权，revoke 立即撤权，q 退出。10 分钟未刷新自动撤权。');
    console.log('原生会话只使用离线接收器。绑定事项后可输入「核对 PR #138」核对直接引用。已交付的本机会话记录不随撤权消失。');
    if (options.explicitState || options.keepState) console.log('本机保留含私有字段的状态，请勿同步或上传。目录 ' + stateDir);
    return;
  }
  console.log('WorkNerve 临时试用已启动（真实安装 DSH Web，临时 profile，仅合成数据）。');
  console.log('DSH 安装: ' + desktop);
  console.log('试用状态目录: ' + stateDir);
  console.log('试用 profile: ' + profile);
  console.log('合成数据库（SQLite/WAL）: ' + (options.legacy ? dbPath : mapDatabase()));
  console.log('WorkNerve 试用 URL: ' + launchUrl + (options.legacy ? '#wnw-r101' : ''));
  console.log(options.personal ? '本机合成接入 · ' + source.audit.tenant + ' / ' + options.personal + '。仅限隔离演练，无企业发布批准。'
    : options.audit ? '本机合成变更台按版本读取 ' + options.audit + ' 的申请、字段变更和审计依据。'
    : options.live ? '来源模式为本机独立合成源，按版本读取 R-101 的两页数据。' : '来源模式: 默认内建手动合成来源（未连接外部来源，不自动轮询）。');
  console.log('');
  console.log('请在 Chrome 或 Edge 打开上面的 URL，临时访问凭据请勿分享。');
  console.log('如果出现预览说明，点“继续”，再从 DSH 左侧栏进入“需求动态”。');
  if (options.agent) console.log('仅在本地固定响应演练。新建会话后，从需求、阶段或任务的「关联会话」设为主目标。返回会话发送一句话读取摘要。已交付内容保留在本机演练会话历史中。');
  if (options.personal) {
    console.log('在本终端逐行输入命令。先 inspect 核对版本和范围，再 install 并按提示确认。');
    console.log('authorize 授权本人读取 R-101 及获准附件，enable 启用。打开需求动态或重新连接，核对排期。');
    console.log('status 查看状态，disable 暂停，enable 恢复。revoke 撤销个人授权并停用。');
    console.log('停用并撤销授权后，可用 uninstall 确认卸载。历史保留，重装需再次授权。');
    if (options.review) console.log('本机排期演练 · 在工作台「核对改期」中报告或输入 report，输入 status 查看进度。核实与批准各需单独确认。');
    if (options.cedar) console.log('upgrade 升级，rollback 回退。切换后请重新连接。可选日历另用 calendar-on 授权、calendar-off 撤权，仅 zhou 可用。');
  } else if (options.tasks) {
    console.log('搜索 TASK-209，分别关联星港与青禾的任务。在“合成数据与连接”里断开星港、更新青禾，再回同一会话核对。');
  } else if (options.verification) {
    console.log('在 R-101 打开「上线前验证」，核对回退检查。逐次模拟来源更新，查看其他检查通过、来源断连和原目标复测。');
  } else if (options.legacy) {
    console.log('旧版 Atlas 可查看 R-101 的计划、阶段和证据。打开“合成数据”，按顺序执行四次模拟改期。');
    console.log('重新使用同一状态目录和 --r101 可从上次的进度继续。');
  } else if (options.live) {
    console.log('打开 R-101，在首次读取后约 12 秒及 27 秒看到交付日从 18 日改到 20 日、22 日。点改期核对联调窗口和回退演练依据。');
    if (options.rollover)
      console.log('模拟业务日从 12/19 开始，在首次试用启动后约 45 秒和 60 秒进入 20、21 日。核对验证超期和交付临期。');
    else if (!options.audit)
      console.log('打开原设计文档，约第 42 秒收到新版。点“新版本 v1.3”，约第 57 秒可定位到实施完成记录。');
    console.log('同一目录将接续上次已收的版本。重新演练请用新试用目录。');
  } else {
    console.log('初次进入业务地图，在当前开发节点上方点“设计文档”。滚轮深入，拖动平移，Esc 返回，Home 回到当前进度。');
    console.log('点“合成数据”中的“模拟来源更新”，查看任务完成后的证据与改期。保留状态目录后重启将恢复到最新版本。');
  }
  console.log('退出: 在本终端输入 q 后回车，或按 Ctrl+C。' +
    (ephemeral && !options.keepState
      ? '将停止本脚本启动的 DSH Host 并清理自动创建的临时状态目录。'
      : '将停止本脚本启动的 DSH Host；保留状态目录（清理时请只删除该试用目录）。'));
  if (!(ephemeral && !options.keepState)) {
    console.log('重启命令示例: $env:WORKNERVE_DSH_DESKTOP_ROOT="' + desktop + '"; node scripts/trial-dsh-workbench.mjs --state "' + stateDir + '"' + (options.agent ? ' --agent' : '') + trialMode());
  }
  if (trace) console.log('（已启用 WORKNERVE_DSH_WORKBENCH_TRACE=1，仅打印固定 Host 状态标记。）');
  console.log('');
}

function trialMode() {
  if (options.workshop) return ' --workshop';
  if (options.tasks) return ' --task-trial';
  if (options.verification) return ' --verification-trial';
  if (options.github) return options.history ? ' --github --history' : ' --github';
  if (options.handoff) return ' --package-trial ' + options.handoff;
  if (options.cedar) return ' --adapter-trial ' + options.cedar + (options.review ? ' --schedule-review' : '');
  if (options.audit) return ' --live-r101 --audit ' + options.audit;
  return options.legacy ? ' --r101' : options.rollover ? ' --live-r101 --rollover' : options.live ? ' --live-r101' : '';
}

function mapDatabase() {
  if (options.personal) return join(stateDir, 'worknerve-personal.sqlite');
  if (options.audit) return join(stateDir, 'worknerve-nextgen-' + options.audit + '.sqlite');
  if (options.live) return join(stateDir, 'worknerve-nextgen-source.sqlite');
  return (!options.agent && process.env.WORKNERVE_DSH_NEXTGEN_DB) || join(stateDir, 'worknerve-nextgen-workspace.sqlite');
}

function startHost({ executable, cli, temp, dbPath }) {
  // Never inherit a source URL. Only this trial's own server may opt in.
  const env = {
    SystemRoot: process.env.SystemRoot,
    PATH: process.env.PATH,
    TEMP: temp,
    TMP: temp,
    USERPROFILE: process.env.USERPROFILE,
    APPDATA: process.env.APPDATA,
    LOCALAPPDATA: process.env.LOCALAPPDATA,
    DSH_HOME: stateDir,
    ELECTRON_RUN_AS_NODE: '1',
    WORKNERVE_DSH_WORKBENCH_DB: dbPath
  };
  if (options.agent) {
    Object.assign(env, { USERPROFILE: stateDir, HOME: stateDir, APPDATA: stateDir, LOCALAPPDATA: stateDir,
      WINDIR: process.env.SystemRoot, PATH: join(process.env.SystemRoot, 'System32') });
    if (source) env.WORKNERVE_DSH_TRIAL_PORT = String(source.audit?.port ?? new URL(source.url).port);
  }
  if (trace) env.WORKNERVE_DSH_WORKBENCH_TRACE = '1';
  // Trial defaults to the business map. Use --r101 for the legacy Atlas experience.
  // The two modes are isolated by separate SQLite files under this trial state.
  env.WORKNERVE_DSH_WORKBENCH_MODE = options.legacy ? 'r101' : 'nextgen';
  if (!options.legacy) {
    env.WORKNERVE_DSH_NEXTGEN_DB = mapDatabase();
    env.WORKNERVE_DSH_TRIAL_IPC = '1';
  }
  if (source?.audit) env.WORKNERVE_DSH_NEXTGEN_R101_AUDIT = JSON.stringify(source.audit);
  else if (source) env.WORKNERVE_DSH_NEXTGEN_R101_URL = source.url;
  if (options.github) env.WORKNERVE_TRIAL_GITHUB = '1';
  if (options.cedar) env.WORKNERVE_TRIAL_CEDAR = options.cedar;
  if (options.handoff) env.WORKNERVE_TRIAL_HANDOFF = options.handoff;
  if (options.rollover) env.WORKNERVE_DSH_NEXTGEN_CLOCK = String(clockStart);
  for (const key of Object.keys(env)) if (env[key] === undefined) delete env[key];
  child = spawn(executable, [
    '--expose-internals', ...(options.agent ? ['--require', join(root, 'scripts', 'trial-native-offline.cjs')] : []),
    cli, '--profile', profileName, '--host', '127.0.0.1', '--port', '0', '--no-open'
  ], { cwd: stateDir, windowsHide: true, stdio: options.legacy ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe', 'ipc'], env });
  childExit = new Promise(resolvePromise => {
    child.once('close', (code, signal) => resolvePromise({ code, signal }));
  });
  child.once('error', error => {
    rejectReady(error);
  });
  child.once('exit', (code, signal) => {
    if (!stopping) {
      rejectReady(Error('DSH Host 提前退出（code=' + String(code) + ', signal=' + String(signal) + '）'));
      void shutdown('host-exit', 1);
    }
  });
  child.stdout.setEncoding('utf8').on('data', chunk => {
    outputBuffer += chunk;
    let newline = outputBuffer.indexOf('\n');
    while (newline >= 0) {
      const line = outputBuffer.slice(0, newline).trimEnd();
      outputBuffer = outputBuffer.slice(newline + 1);
      handleHostLine(line);
      newline = outputBuffer.indexOf('\n');
    }
  });
  child.stderr.setEncoding('utf8').on('data', chunk => {
    stderrTail = (stderrTail + chunk).slice(-3000);
  });
}

async function shutdown(reason, code = 0) {
  if (shuttingDown) return shuttingDown;
  stopping = true;
  shuttingDown = (async () => {
    githubTerminal?.close();
    workshop?.close();
    source?.close();
    try { rl?.close(); } catch { /* already closed */ }
    if (child && child.exitCode === null && child.signalCode === null) {
      if (child.connected) {
        const closed = new Promise(resolve => {
          child.on('message', message => { if (message === 'WORKNERVE_TRIAL_CLOSED') resolve(true); });
          child.send('WORKNERVE_TRIAL_CLOSE', error => { if (error) resolve(false); });
        });
        if (!await Promise.race([closed, childExit.then(() => false), delay(3000, false, { ref: false })]))
          console.warn('工作区未确认正常关闭，重启后可能需要重新确认合成授权。');
      }
      try { child.kill(); } catch { /* own child already gone */ }
      const stopped = await Promise.race([childExit.then(() => true), delay(5000, false, { ref: false })]);
      if (!stopped) {
        try { child.kill('SIGKILL'); } catch { /* best effort for own child */ }
      }
    }
    profileLease?.close();
    profileLease = undefined;
    let removed = false;
    if (removeStateOnExit && stateDir && existsSync(stateDir)) {
      try {
        await rm(stateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
        removed = true;
      } catch (error) {
        console.error('清理自动临时状态目录失败: ' + stateDir + ' (' + String(error?.code ?? 'error') + ')');
      }
    }
    if (['user-quit', 'SIGINT', 'SIGTERM'].includes(reason)) {
      console.log('已停止本脚本启动的 DSH Host。');
      if (options.explicitState) {
        console.log('已保留--state 试用目录: ' + stateDir);
        console.log('继续试用: 使用同一 --state 路径重新运行本脚本；清理: 仅删除该试用目录。');
      } else if (options.keepState) {
        console.log('已保留临时试用目录: ' + stateDir);
        console.log('继续试用: node scripts/trial-dsh-workbench.mjs --state "' + stateDir + '"' + trialMode());
      } else if (removed) {
        console.log('已清理自动创建的临时状态目录: ' + stateDir);
      }
    } else if (reason === 'host-exit') {
      console.error('DSH Host 意外退出，退出码 ' + String(code) + '。');
    } else {
      console.error('WorkNerve 试用启动失败；已尽力清理本脚本自有进程/临时资源。');
    }
    process.exit(code);
  })();
  return shuttingDown;
}

process.on('SIGINT', () => { void shutdown('SIGINT', 0); });
process.on('SIGTERM', () => { void shutdown('SIGTERM', 0); });
process.on('exit', () => {
  profileLease?.close();
  if (child && child.exitCode === null && child.signalCode === null) {
    try { child.kill(); } catch { /* own child */ }
  }
  if (removeStateOnExit && stateDir && existsSync(stateDir)) {
    try { rmSync(stateDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }); } catch { /* best effort on abrupt exit */ }
  }
});

try {
  let desktop;
  try {
    desktop = await realpath(desktopRoot);
  } catch {
    throw Error('无法访问 WORKNERVE_DSH_DESKTOP_ROOT=' + desktopRoot);
  }
  const executable = join(desktop, 'DeepSeek Harness.exe');
  const cli = join(desktop, 'resources/app.asar/dsh/node_modules/@deepseek-ai/dsh-desktop-host/lib/cli.js');
  try {
    await access(executable);
  } catch {
    throw Error('WORKNERVE_DSH_DESKTOP_ROOT 下未找到已验证的 DSH Desktop 安装（需要 DeepSeek Harness.exe）');
  }
  let binding;
  if (options.handoff) {
    distribution = (await import('./trial-handoff.cjs')).default;
    if (options.fromWorkshop) imported = distribution.importCopy(options.fromWorkshop);
    const { parseStrictJson } = await import('@worknerve/contracts/delta');
    const { scope, members } = parseStrictJson(distribution.policy()).value;
    const selected = members.find(item => item.id === options.handoff);
    if (!selected) throw Error('该试用成员未登记');
    binding = { ...scope, ...selected, source: () => parseStrictJson(distribution.source()).value };
  }
  const terminal = options.personal && (await import('./trial-adapter-console.mjs')).adapterConsole(options.machine, binding);
  await prepareState();
  if (options.workshop) workshop = (await import('./trial-workshop.mjs')).openWorkshop(stateDir);
  const prepared = await prepareProfile();
  if (binding) {
    const { startHandoffReleaseLog } = await import('./trial-release-log.mjs');
    source = await startHandoffReleaseLog(binding);
  } else if (options.cedar) {
    const { startTrialReleaseLog } = await import('./trial-release-log.mjs');
    // Only the synthetic source advances these zero-byte release markers.
    // They carry no business records, grants, read checkpoints or decisions.
    const marker = sequence => join(stateDir, '.cedar-published-' + sequence);
    const published = options.review && {
      through: [8, 7].find(sequence => existsSync(marker(sequence))) ?? 6,
      mark: sequence => writeFileSync(marker(sequence), '', { flag: 'wx' })
    };
    source = await startTrialReleaseLog('cedar', options.cedar, options.review, published);
  } else if (options.audit) source = await (await import('./trial-release-log.mjs')).startTrialReleaseLog(options.audit);
  else if (options.live) source = await (await import('./trial-r101-source.mjs')).startTrialSource({ rollover: options.rollover });
  if (options.rollover) {
    // Preserve the simulation across restarts without writing the source DB.
    const path = join(stateDir, '.worknerve-rollover-start');
    try { await writeFile(path, '', { flag: 'wx' }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    clockStart = Math.floor((await stat(path)).mtimeMs);
  }
  startHost({ executable, cli, temp: prepared.temp, dbPath: prepared.dbPath });
  workshop?.connect(child);
  let timer;
  const timeout = new Promise((_, rejectPromise) => {
    timer = setTimeout(() => rejectPromise(Error('等待 DSH Web 启动超时（30 秒）')), 30000);
  });
  try {
    await Promise.race([ready, timeout]);
  } finally {
    clearTimeout(timer);
  }
  if (options.github) githubTerminal = (await import('./github-console.mjs')).githubConsole(child, options.history);
  rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  if (terminal) child.on('message', message => { if (message?.adapter) terminal.show(message.adapter); });
  rl.on('line', line => {
    if (['q', 'quit', 'exit'].includes(line.trim().toLowerCase())) void shutdown('user-quit', 0);
    else if (githubTerminal) githubTerminal.line(line.trim());
    else if (terminal && child.connected && line.trim().length <= 80) child.send('adapter:' + terminal.line(line.trim()));
  });
  showReadyInstructions({ executable, desktop, dbPath: prepared.dbPath, temp: prepared.temp, profile: prepared.profile });
} catch (error) {
  const safe = String(error?.message ?? error).replace(/https?:\/\/\S+/g, '[url omitted]');
  console.error('WorkNerve 试用启动错误: ' + (options.github ? '请检查安装、独立目录和配置。' : safe));
  const tail = stderrTail.trim().split(/\r?\n/).slice(-6).join('\n').replace(/https?:\/\/\S+/g, '[url omitted]');
  if (tail && !options.github) console.error('DSH Host stderr（末尾，已去除 URL）:\n' + tail);
  await shutdown('error', 1);
}
