'use strict';

// 分流模式：查看当前模式，或切到 rule / global / direct。
//
// 用法：
//   metactl mode              查看当前分流模式
//   metactl mode rule         切到规则模式
//   metactl mode global       切到全局模式
//   metactl mode direct       切到直连模式
//
// 只影响当前内核进程，不落盘；重启后回到配置默认值。

const mode = require('../mode');

async function run(ctx, args, opts) {
  const { logger } = ctx;
  const want = args && args[0] ? String(args[0]) : '';

  if (!want) {
    const cur = await mode.current(ctx);
    const out = { mode: cur.mode, label: mode.labelOf(cur.mode) };
    logger.json(out);
    logger.info(`当前分流模式: ${out.mode}（${out.label}）`);
    logger.info('切换: metactl mode rule | global | direct');
    return out;
  }

  const r = await mode.set(ctx, want);
  const out = { mode: r.mode, label: r.label };
  logger.json(out);
  logger.ok(`分流模式已切换为 ${r.mode}（${r.label}）`);
  logger.info('提示: 只影响当前内核进程，重启后回到配置默认值');
  return out;
}

module.exports = { run };
