'use strict';

// 交互：先选全局/当前项目，再选智能体；脚本可用 --scope 与 --to。
// 与 skill 正文里的「开/关代理」不是一回事。

const readline = require('readline');
const skillInstall = require('../skill-install');
const { fail } = require('../errors');

const ACTIONS = ['install', 'remove'];

function collectTo(opts) {
  const raw = opts && opts.to;
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  return [raw];
}

function ask(rl, question) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => resolve(String(answer || '').trim()));
  });
}

async function promptScope(rl, action) {
  const verb = action === 'remove' ? '移除' : '安装';
  process.stdout.write(`选择${verb}范围：\n`);
  process.stdout.write('  1) 全局（用户目录，所有项目可用）\n');
  process.stdout.write('  2) 当前项目（仅本仓库/本目录）\n');
  process.stdout.write('  q) 取消\n');
  const answer = (await ask(rl, '请输入编号: ')).toLowerCase();
  if (!answer || answer === 'q' || answer === 'quit') {
    fail('E_USAGE', '已取消', '需要时可再执行 metactl skill');
  }
  if (answer === '1' || answer === 'g' || answer === 'global') return 'global';
  if (answer === '2' || answer === 'p' || answer === 'project') return 'project';
  fail('E_USAGE', '无效选项: ' + answer, '请输入 1（全局）或 2（当前项目）');
}

async function promptTargets(rl, targets, action) {
  const title = action === 'remove' ? '选择要移除 skill 的智能体' : '选择要把 skill 安装到哪些智能体';
  process.stdout.write(title + '：\n');
  targets.forEach((t, i) => {
    const mark = t.enabled ? '（已安装）' : '';
    process.stdout.write(`  ${i + 1}) ${t.label}${mark}\n`);
  });
  process.stdout.write('  a) 全部\n');
  process.stdout.write('  q) 取消\n');

  const answer = (await ask(rl, '请输入编号（多个用逗号分隔）: ')).toLowerCase();
  if (!answer || answer === 'q' || answer === 'quit') {
    fail('E_USAGE', '已取消', '需要时可再执行 metactl skill');
  }
  if (answer === 'a' || answer === 'all' || answer === '*') {
    return targets.map((t) => t.id);
  }

  const ids = [];
  for (const part of answer.split(/[,，\s]+/)) {
    if (!part) continue;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 1 || n > targets.length) {
      fail('E_USAGE', '无效选项: ' + part, '请输入列表中的编号，例如 1,3 或 a');
    }
    ids.push(targets[n - 1].id);
  }
  if (!ids.length) {
    fail('E_USAGE', '未选择任何通道', '请输入编号，例如 1,2 或 a');
  }
  return ids;
}

async function promptInteractive(action, loc) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const scope = await promptScope(rl, action);
    const targets = skillInstall.listTargets(scope, loc);
    const ids = await promptTargets(rl, targets, action);
    return { scope, ids: skillInstall.normalizeIds(ids) };
  } finally {
    rl.close();
  }
}

function resolveScopeFlag(opts) {
  if (opts && opts.scope) return skillInstall.normalizeScope(opts.scope);
  return null;
}

async function resolveSelection(opts, action, loc) {
  const fromFlag = collectTo(opts);
  const scopeFlag = resolveScopeFlag(opts);

  if (fromFlag.length) {
    // 脚本：有 --to 时范围默认 global，也可显式 --scope project
    return {
      scope: scopeFlag || 'global',
      ids: skillInstall.normalizeIds(fromFlag),
    };
  }

  const wantJson = !!(opts && opts.json);
  const tty = !!(process.stdin.isTTY && process.stdout.isTTY);
  if (wantJson || !tty) {
    fail('E_USAGE', '非交互环境请用 --scope 与 --to',
      '交互: metactl skill\n脚本: metactl skill --scope global --to cursor');
  }

  // 交互：即使写了 --scope，仍弹出智能体菜单；范围用 flag 或再问一遍
  if (scopeFlag) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    try {
      const targets = skillInstall.listTargets(scopeFlag, loc);
      const ids = await promptTargets(rl, targets, action);
      return { scope: scopeFlag, ids: skillInstall.normalizeIds(ids) };
    } finally {
      rl.close();
    }
  }

  return promptInteractive(action, loc);
}

function resolveAction(args) {
  const raw = args && args[0] != null ? String(args[0]).trim().toLowerCase() : '';
  if (!raw || raw === 'install') return 'install';
  if (raw === 'remove' || raw === 'uninstall') return 'remove';
  fail('E_USAGE', `未知动作: ${args[0]}`,
    '用法: metactl skill            # 交互安装\n      metactl skill remove     # 交互移除');
}

function locationOpts(opts) {
  return {
    homedir: opts && opts.skillHome ? opts.skillHome : undefined,
    projectRoot: opts && opts.skillProject ? opts.skillProject : undefined,
  };
}

async function run(ctx, args, opts) {
  const { logger } = ctx;
  const action = resolveAction(args);
  const loc = locationOpts(opts || {});
  const { scope, ids } = await resolveSelection(opts || {}, action, loc);

  const io = Object.assign({ programRoot: ctx.programRoot, scope }, loc);
  const results = action === 'install'
    ? skillInstall.install(ids, io)
    : skillInstall.remove(ids, io);

  const out = { action, scope, targets: results };
  logger.json(out);

  if (!(opts && opts.json)) {
    const scopeLabel = scope === 'project' ? '当前项目' : '全局';
    logger.info(`范围: ${scopeLabel}`);
    for (const r of results) {
      if (action === 'install') {
        logger.ok(`已安装到 ${r.id}: ${r.path}`);
        if (r.restartHint) {
          logger.info('WorkBuddy 可能需要重启后才会加载新 skill');
        } else {
          logger.info(`已写入；若 ${r.id} 客户端已在运行，重新打开或刷新后再试`);
        }
      } else {
        logger.ok(r.removed
          ? `已从 ${r.id} 移除: ${r.path}`
          : `${r.id} 未安装，无需移除`);
      }
    }
  }
  return out;
}

module.exports = { run, ACTIONS };
