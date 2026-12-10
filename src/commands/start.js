'use strict';

const lifecycle = require('../lifecycle');

async function run(ctx) {
  const { cfg, logger } = ctx;
  const rec = await lifecycle.startKernel(ctx);
  const out = {
    running: true,
    pid: rec.pid,
    startedAt: rec.startedAt,
    version: rec.version,
    controller: cfg.ports.externalController,
    mixedPort: cfg.ports.mixedPort,
  };
  logger.json(out);
  logger.ok(`内核已启动 PID ${rec.pid}${rec.version ? ` (${rec.version})` : ''}`);
  logger.info(`控制器 ${cfg.ports.externalController}，代理端口 ${cfg.ports.mixedPort}`);
  logger.info('系统代理未自动开启；开代理：metactl proxy on（前台会话，Ctrl+C 只关代理）或 metactl connect（一键会话）');
  return out;
}

module.exports = { run };
