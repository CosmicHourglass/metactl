'use strict';

const { Command, Option } = require('commander');
const pkg = require('../package.json');
const logger = require('./logger');
const context = require('./context');
const catalog = require('./command-catalog');
const { toExitCode } = require('./errors');
const { EXIT } = require('./constants');

const COMMANDS = {
  version: require('./commands/version'),
  test: require('./commands/test'),
  sub: require('./commands/sub'),
  kernel: require('./commands/kernel'),
  fix: require('./commands/fix'),
  speed: require('./commands/speed'),
  route: require('./commands/route'),
  select: require('./commands/select'),
  mode: require('./commands/mode'),
  connect: require('./commands/connect'),
  disconnect: require('./commands/disconnect'),
  env: require('./commands/env'),
  web: require('./commands/web'),
  start: require('./commands/start'),
  stop: require('./commands/stop'),
  restart: require('./commands/restart'),
  status: require('./commands/status'),
  proxy: require('./commands/proxy'),
  skill: require('./commands/skill'),
  help: require('./commands/help'),
  uninstall: require('./commands/uninstall'),
};

// 短说明与 help 同源，避免装配与速查漂移
const DESCRIPTIONS = catalog.descriptions();

// 全局选项同时挂在 program 与每个子命令上：
// 既支持 metactl --json status，也支持 metactl status --json。
// 例外：常驻会话命令（connect / web）不挂 --json——前台交互命令没有
// 结构化输出可给，脚本请用短命令组合（start / stop / proxy off / disconnect）。
function addGlobals(cmd, opts) {
  const o = opts || {};
  cmd.addOption(new Option('--home <dir>', '覆盖运行态目录（默认项目内 .runtime）'));
  if (!o.noJson) cmd.addOption(new Option('--json', '以 JSON 输出结果'));
  cmd.addOption(new Option('--quiet', '静默输出'));
  cmd.addOption(new Option('-v, --verbose', '输出调试信息'));
  return cmd;
}

function makeHandler(program, name) {
  return async function (...args) {
    const cmd = args[args.length - 1];
    const own = cmd && typeof cmd.opts === 'function' ? cmd.opts() : {};
    const glob = program.opts();
    const opts = Object.assign({}, glob, own);
    const positional = args.slice(0, -2); // 去掉 commander 追加的 opts 与 command
    try {
      const ctx = context.create(opts);
      return await COMMANDS[name].run(ctx, positional, opts);
    } catch (err) {
      logger.printError(err);
      process.exitCode = toExitCode(err);
    }
  };
}

function build() {
  const program = new Command();
  program
    .name('metactl')
    .description('Windows 上管理 mihomo(Clash.Meta) 内核的命令行工具')
    .version(pkg.version, '-V, --version');
  program.enablePositionalOptions();
  program.exitOverride();
  // 关掉 commander 默认 help 子命令，改用产品级 metactl help 速查；-h/--help 仍保留
  program.addHelpCommand(false);
  addGlobals(program);

  addGlobals(program.command('sub')
    .description(DESCRIPTIONS.sub)
    .option('--sub <url>', '订阅地址（首次必填；URL 来源下无参可复用已保存地址）'))
    .action(makeHandler(program, 'sub'));

  addGlobals(program.command('kernel')
    .description(DESCRIPTIONS.kernel)
    .argument('[action]', 'status | install | update', 'status')
    .option('--force', 'install 也强制重新下载；update 默认强制')
    .option('--arch <arch>', 'CPU 架构 auto|x64|ia32|arm64')
    .option('--compatible', '下载 compatible 兼容版内核（老 CPU）')
    .option('--mirror <url>', 'GitHub 下载镜像前缀（受限网络时自行指定，源码不内置镜像）')
    .option('--from-file <zip>', '从本地 mihomo zip 安装内核（下载反复失败或完全离线时用）')
    .option('--sha256 <hex>', '配合 --from-file 校验本地包完整性'))
    .action(makeHandler(program, 'kernel'));

  for (const name of ['stop', 'status', 'test', 'version', 'route']) {
    addGlobals(program.command(name).description(DESCRIPTIONS[name]))
      .action(makeHandler(program, name));
  }

  // --dns-system 仅本次启动有效：用临时配置覆写直连 DNS，不落盘
  const dnsSystemOpt = new Option('--dns-system', '本次启动：直连 DNS 使用系统解析器（不落盘）');
  addGlobals(program.command('start').description(DESCRIPTIONS.start)
    .addOption(dnsSystemOpt))
    .action(makeHandler(program, 'start'));
  addGlobals(program.command('restart').description(DESCRIPTIONS.restart)
    .addOption(new Option('--dns-system', '本次启动：直连 DNS 使用系统解析器（不落盘）')))
    .action(makeHandler(program, 'restart'));

  addGlobals(program.command('fix')
    .description(DESCRIPTIONS.fix)
    .option('--force', '即使当前代理不是 metactl 设置的也强制关闭（仅关闭，保留原 ProxyServer 值）'))
    .action(makeHandler(program, 'fix'));

  addGlobals(program.command('speed')
    .description(DESCRIPTIONS.speed)
    .option('--group <name>', '只测指定代理组（可重复）', (v, prev) => { prev.push(v); return prev; }, [])
    .option('--url <url>', '延迟测试地址（默认取订阅健康检查地址，否则 cp.cloudflare.com）')
    .option('--timeout <ms>', '单节点超时毫秒（默认 10000）')
    .option('--limit <n>', '只显示延迟最低的前 n 个节点'))
    .action(makeHandler(program, 'speed'));

  addGlobals(program.command('select')
    .description(DESCRIPTIONS.select)
    .argument('[group]', '策略组名（省略则列出所有组；支持模糊匹配）')
    .argument('[node]', '节点名（省略则列出该组候选；支持模糊匹配）')
    .option('--flush', '切换后关闭已有连接，使新节点立即对当前流量生效')
    .option('--test', '列出或交互选择前先对该组节点测速')
    .action(makeHandler(program, 'select')));

  addGlobals(program.command('mode')
    .description(DESCRIPTIONS.mode)
    .argument('[mode]', 'rule | global | direct（省略则查看当前）')
    .action(makeHandler(program, 'mode')));

  addGlobals(program.command('connect')
    .description(DESCRIPTIONS.connect)
    .option('--dns-system', '本次启动：直连 DNS 使用系统解析器（不落盘）')
    .action(makeHandler(program, 'connect')), { noJson: true });

  addGlobals(program.command('disconnect')
    .description(DESCRIPTIONS.disconnect)
    .option('--force', '系统代理无法精确恢复时仍强行关闭')
    .action(makeHandler(program, 'disconnect')));

  addGlobals(program.command('env')
    .description(DESCRIPTIONS.env)
    .option('--shell <shell>', '赋值语法：powershell（默认）或 cmd', 'powershell')
    .action(makeHandler(program, 'env')));

  addGlobals(program.command('web')
    .description(DESCRIPTIONS.web)
    .option('--port <port>', '网页服务端口（默认取配置文件里的 webPort）')
    .option('--no-open', '不自动打开浏览器')
    .option('--dns-system', '本次启动：直连 DNS 使用系统解析器（不落盘）')
    .action(makeHandler(program, 'web')), { noJson: true });

  addGlobals(program.command('proxy')
    .description(DESCRIPTIONS.proxy || '开启 / 恢复 / 修复 Windows 系统代理')
    .argument('<action>', 'on | off | fix')
    .option('--force', 'off 时仅关闭代理而不恢复；fix 时强制关闭外来代理')
    .action(makeHandler(program, 'proxy')), { noJson: true });

  addGlobals(program.command('skill')
    .description(DESCRIPTIONS.skill)
    .argument('[action]', '省略则交互安装；remove 为交互移除', 'install')
    .option('--scope <scope>', '非交互范围：global（全局）或 project（当前项目）')
    .option('--to <target>', '非交互通道：cursor|claude|codex|workbuddy|all（可重复）',
      (v, prev) => { prev.push(v); return prev; }, []))
    .action(makeHandler(program, 'skill'));

  // 产品级速查；保留 commander 自带的 -h/--help 用法说明
  addGlobals(program.command('help')
    .description(DESCRIPTIONS.help)
    .action(makeHandler(program, 'help')));

  addGlobals(program.command('uninstall')
    .description(DESCRIPTIONS.uninstall)
    .option('--purge', '连订阅快照与配置一起删除（默认保留）')
    .action(makeHandler(program, 'uninstall')));

  return program;
}

async function main(argv) {
  const program = build();
  try {
    await program.parseAsync(argv);
  } catch (err) {
    // commander 已自行把错误/帮助文本写到 stderr/stdout，这里只决定退出码
    if (err && typeof err.code === 'string' && err.code.indexOf('commander.') === 0) {
      process.exitCode = err.exitCode === 0 ? EXIT.OK : EXIT.USAGE;
      return;
    }
    logger.printError(err);
    process.exitCode = toExitCode(err);
  }
}

module.exports = { main, build };
