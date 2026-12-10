'use strict';

// 产品级命令速查：与 commander 的 -h/--help 并存；文案来自 command-catalog。

const catalog = require('../command-catalog');

async function run(ctx, args, opts) {
  const { logger } = ctx;
  const commands = catalog.list();
  const out = { commands };
  logger.json(out);

  if (!(opts && opts.json)) {
    logger.raw('metactl 命令速查（详细用法见 metactl <命令> -h）');
    const width = commands.reduce((w, c) => Math.max(w, c.name.length), 0);
    for (const c of commands) {
      const pad = ' '.repeat(width - c.name.length);
      logger.raw(c.name + pad + '  ' + c.summary);
    }
    logger.raw('');
    logger.raw('全局选项: --json  --quiet  -v/--verbose  --home <目录>');
  }
  return out;
}

module.exports = { run };
