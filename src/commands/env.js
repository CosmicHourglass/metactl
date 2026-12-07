'use strict';

// 输出代理环境变量，供编排脚本 / skill 注入到不读系统代理的进程。
// 不要求内核正在运行——端口来自本地配置；真正出网仍需先 connect。

const proxyEnv = require('../proxy-env');

async function run(ctx, args, opts) {
  const { logger } = ctx;
  const env = proxyEnv.build(ctx.cfg);
  const out = {
    mixedPort: env.mixedPort,
    httpProxy: env.httpProxy,
    httpsProxy: env.httpsProxy,
    allProxy: env.allProxy,
    noProxy: env.noProxy,
    shell: opts.shell || 'powershell',
  };
  logger.json(out);

  // --json 时上面已输出结构化结果；非 JSON 时打印可直接求值的赋值行
  if (!opts.json) {
    const text = proxyEnv.formatShell(env, opts.shell || 'powershell');
    logger.raw(text.replace(/\n$/, ''));
  }
  return out;
}

module.exports = { run };
