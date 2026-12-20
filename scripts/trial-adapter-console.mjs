// The terminal exposes a fixed vocabulary. A short confirmation identifies
// the exact live preview. The Host retains the full, expiring plan token.
export function adapterConsole(machine, binding) {
  let ticket;
  function line(input) {
    if (machine) return input;
    if (ticket && input === 'confirm ' + ticket.slice(0, 6)) return 'confirm ' + ticket;
    return input;
  }
  const scope = (binding ? binding.tenant + ' 项目 ' + binding.project : 'Cedar 项目 gated') + ' 的 R-101 改期、阶段及获准附件';
  function show(result) {
    if (machine) return console.log((binding ? 'Package ' : 'Cedar ') + JSON.stringify(result));
    const { status, state, operation, target } = result;
    if (status === 'confirm') ticket = result.ticket;
    if (result.profiles) {
      console.log('本机隔离试用目录 · 仅匹配内置规则和固定内容，不执行安装脚本。');
      for (const p of result.profiles) {
        console.log('第 ' + p.version + ' 版 · ' + scope + (p.optional?.length ? '，可单独订阅项目日历' : ''));
        if (binding) console.log('  ' + p.terms.process + '/' + p.terms.state + ' · ' + p.terms.action +
          ' · 交付日期字段 ' + p.terms.field + '\n  离线候选 ' + p.candidate);
        console.log('  内容摘要 ' + p.digest);
      }
      if (!binding) console.log('两版均用 cedar.window.v1，依据合成变更台最终审计记录中的 shipOn 变更读取交付日期。回放结果仅供核实。');
    }
    if (state) {
      const who = binding ? state.account + (binding.design ? '（可读设计附件）' : '（不含设计附件）') :
        state.canSubscribe ? '周岚（可读设计附件）' : '林晓（不含设计附件）';
      const version = state.version ? '已安装第 ' + state.version + ' 版' : '尚未安装';
      const calendar = !state.canSubscribe ? '无项目日历权限' : state.calendar ? '日历已授权' : '日历未授权';
      const progress = !state.running ? '已停止读取排期' : state.cursor ? '已接收修订 ' + state.cursor : '正在建立初始排期';
      console.log([who, version, state.authorized ? '本人已授权' : '本人未授权',
        state.running ? '已启用' : '未运行', calendar, progress].join(' · '));
      if (state.pending) console.log('切换尚未提交，业务已停用。请退出后用原目录重启，核实授权。');
    }
    if (status === 'confirm') {
      const text = {
        install: '安装后仍不读业务。请另行输入 authorize 授权读取 ' + scope + '，再用 enable 启用。',
        upgrade: '改期和已接收的记录不变。新版本增加可选日历，不自动订阅。',
        rollback: '保留已经提交的改期和依据，移除日历读取和缓存，不恢复已撤销的权限。',
        uninstall: '移除本人的本地安装，保留来源标识、已提交的改期与依据。重装后必须重新授权。'
      };
      if (operation === 'upgrade' || operation === 'rollback') console.log('切换将关闭旧连接。个人关联和主目标保留，工作台需重新连接。');
      console.log('将' + ({ install: '安装', upgrade: '升级至', rollback: '回退至', uninstall: '卸载' })[operation] +
        '第 ' + target.version + ' 版。' + text[operation]);
      console.log('目标摘要 ' + result.digest);
      console.log('确认本地操作请在两分钟内输入 confirm ' + ticket.slice(0, 6));
    } else if (status === 'blocked') console.log('当前版本、授权或成员范围不允许该操作。卸载前请先 disable 再 revoke。输入 status 核对。');
    else if (status === 'busy') console.log('上一步尚未结束，请稍后输入 status 核对。');
    else if (status === 'stale') console.log('确认已过期或实例已变化，请重新查看变更后再确认。');
    else if (status === 'restored') console.log('切换失败，已保留原版本。请重新连接工作台并核对会话目标。');
    else if (status === 'unavailable') console.log('无法验证当前接入或操作未提交。请核查文件并用 status 检查状态。');
    else if (state && !state.pending) {
      if (!state.version) console.log('输入 install 查看安装范围。');
      else if (!state.authorized) console.log('如同意本人只读访问 ' + scope + '，请输入 authorize。');
      else if (!state.enabled) console.log('输入 enable 开始读取。');
    }
  }
  return { line, show };
}
