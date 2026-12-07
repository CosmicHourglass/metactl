'use strict';

const lifecycle = require('../lifecycle');
const proxy = require('../proxy');
const proc = require('../process');

async function run(ctx) {
  const { cfg, logger } = ctx;
  const before = await proc.stop(ctx);
  let rec;
  try {
    rec = await lifecycle.startKernel(ctx);
  } catch (e) {
    // 旧进程已停、新进程没起来：系统代理若仍指向本工具就会断网。
    // 对齐 connect 的回滚思路，把悬空代理收掉。
    try { proxy.repair(ctx, false); }
    catch (_) { /* 收代理失败不掩盖原始启动错误 */ }
    throw e;
  }
  const out = {
    running: true,
    previousPid: before.pid || null,
    pid: rec.pid,
    version: rec.version,
    controller: cfg.ports.externalController,
  };
  logger.json(out);
  logger.ok(`内核已重启 PID ${rec.pid}${before.pid ? ` (原 ${before.pid})` : ''}`);
  logger.info('系统代理设置保持不变');
  logger.info('提示: 节点选择不落盘，重启后回到订阅里的默认线路');
  return out;
}

module.exports = { run };
